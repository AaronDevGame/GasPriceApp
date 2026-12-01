import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type PressableProps } from 'react-native';

import { useAuth } from '@/auth/auth-provider';
import { isAppForeground, subscribeToAppVisibility } from '@/auth/foreground';
import { AppIcon } from '@/components/app-icon';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderAccent, WebHeaderMutedText, WebHeaderText } from '@/constants/theme';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';
import { MapController } from './controller';
import { mapCache } from './cache';
import { fetchDrivingRoute, routingConfigured, type DrivingRoute } from './driving-route';
import MapRenderer from './map-renderer';
import { LocationPulse } from './location-pulse';
import { locationControl } from './mobile-city-labels';
import { StationPriceDetails, type StationDirectionsState } from './station-price-cards';
import { stationPriceLookup, type StationPricing, type StationPriceSource } from './station-prices';
import type { Station, StationMarker } from './stations';
import { defaultMapCamera, levelNames, mapAreas, mapLevel, mapLevelButtons, metroManilaBounds, zoomForLevel } from './hierarchy';
import { boundsCenter, cameraCenter, fitZoom, inBox, MAX_ZOOM } from './geometry';
import { mapAreaForLocation, locationForMapArea } from '@/fuel/selection';
import type { LocationPermission } from '@/fuel/location-error';
import { requestLocation } from '@/fuel/location';
import type { Coordinates, DoePriceLocation } from '@/fuel/api';
import type { LocationFocus, MapSnapshot, Point, Viewport, ZoomFocus } from './types';

const empty: MapSnapshot = { index: null, cities: [], features: [], prices: new Map(), pendingPriceIds: new Set(),
  viewport: null, loading: true, detail: false, error: null };
const showMapCredits = false;
const searchOrange = '#FF8A3D';
const searchInk = '#572500';
const locationIconColors = { selected: colors.accent, idle: colors.muted };
export type FuelMapHandle = {
  refresh(): Promise<void>;
  clearSelection(): void;
  focusStation(station: StationMarker, cityId: string): boolean;
};

export default function FuelMap({ ref, foregroundRefreshing = false, onForegroundRefreshChange, location, manualLocation, userLocation, userCoordinates, onReturnToLocation, onRequestLocation, locationPermission, locationNote, locationBusy, locations = [], onLocationChange, active = true, initialLocationPending = false, stationPriceSource, citySearchButton, citySearchInput, children }: {
  location?: DoePriceLocation | null;
  manualLocation?: DoePriceLocation | null;
  userCoordinates?: Coordinates | null;
  userLocation?: DoePriceLocation | null;
  stationPriceSource?: StationPriceSource;
  citySearchButton?: PressableProps;
  citySearchInput?: ReactNode;
  children?: ReactNode;
  onReturnToLocation?(): void;
  onRequestLocation?(): void;
  locationPermission?: LocationPermission;
  locationNote?: string;
  locationBusy?: boolean;
  locations?: DoePriceLocation[];
  onLocationChange?(location: DoePriceLocation, cityId?: string): void;
  active?: boolean;
  initialLocationPending?: boolean;
  ref?: Ref<FuelMapHandle>;
  foregroundRefreshing?: boolean;
  onForegroundRefreshChange?(refreshing: boolean): void;
}) {
  const { session, loading: authLoading } = useAuth();
  const authenticated = session?.state === 'authenticated';
  const focused = useIsFocused();
  const eligible = active && focused;
  const mapActive = eligible && isAppForeground();
  const eligibility = useRef(eligible);
  const authState = useRef(authenticated);
  const locating = useRef(initialLocationPending);
  const updateActivity = useRef<((visible: boolean) => void) | null>(null);
  const [showCredits, setShowCredits] = useState(false);
  const [showStationCredit, setShowStationCredit] = useState(true);
  const [trafficEnabled, setTrafficEnabled] = useState(false);
  const [snapshot, setSnapshot] = useState(empty);
  const [locationControlWidth, setLocationControlWidth] = useState(0);
  const [mapSelection, setMapSelection] = useState<{ id: string | null; targetId: string | undefined } | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{ focus: ZoomFocus; location: LocationFocus | null; areaId?: string } | null>(null);
  const [locationRequest, setLocationRequest] = useState<{ point: Point; mode: 'city' | 'position' } | null>(null);
  const [locationHelp, setLocationHelp] = useState<'request' | 'blocked' | null>(null);
  const [stationDetails, setStationDetails] = useState<StationMarker | null>(null);
  const [directions, setDirections] = useState<StationDirectionsState | null>(null);
  const directionsRequest = useRef<AbortController | null>(null);
  const cancelDirections = useCallback(() => {
    directionsRequest.current?.abort();
    directionsRequest.current = null;
  }, []);
  useEffect(() => cancelDirections, [cancelDirections]);
  const openStation = useCallback((station: StationMarker | null) => {
    cancelDirections();
    setDirections(null);
    setStationDetails(station);
  }, [cancelDirections]);
  const controller = useRef<MapController | null>(null);
  const lastViewport = useRef<Viewport | null>(null);
  const refreshRequest = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    const next = controller.current;
    if (!next?.isActive()) return Promise.resolve();
    if (refreshRequest.current) return refreshRequest.current;
    onForegroundRefreshChange?.(true);
    const request = next.refreshAndWait().finally(() => {
      if (controller.current === next) {
        refreshRequest.current = null;
        onForegroundRefreshChange?.(false);
      }
    });
    refreshRequest.current = request;
    return request;
  }, [onForegroundRefreshChange]);
  const clearSelection = useCallback(() => {
    setMapSelection(null);
    setZoomCommand(null);
    openStation(null);
  }, [openStation]);
  useEffect(() => {
    mapCache.setSession(authenticated ? String(session?.playerId ?? 'authenticated') : null);
    controller.current?.resetPriceRequests();
  }, [authenticated, session?.playerId]);
  useEffect(() => {
    const next = new MapController();
    controller.current = next;
    const unsubscribe = next.subscribe(() => setSnapshot(next.getSnapshot()));
    next.setActive(eligibility.current && isAppForeground());
    next.setAuthenticated(authState.current);
    void next.start().then(() => { if (lastViewport.current) next.idle(lastViewport.current, true); });
    const activity = (visible: boolean) => {
      if (!next.setActive(eligibility.current && visible)) return;
      const initialLocationTransition = locating.current;
      void next.start().then(() => {
        if (controller.current !== next || !next.isActive() || !next.snapshot.viewport) return;
        // Reuse any cached prices during the initial permission dialog and camera transition.
        // Later screen/app returns explicitly refresh current prices.
        if (initialLocationTransition) next.idle(next.snapshot.viewport, true);
        else void refresh();
      });
    };
    updateActivity.current = activity;
    const unsubscribeVisibility = subscribeToAppVisibility(activity);
    return () => {
      unsubscribeVisibility(); unsubscribe(); next.dispose();
      controller.current = null; updateActivity.current = null; refreshRequest.current = null;
      onForegroundRefreshChange?.(false);
    };
  }, [refresh, onForegroundRefreshChange]);
  useEffect(() => {
    authState.current = authenticated;
    controller.current?.setAuthenticated(authenticated);
  }, [authenticated]);
  useEffect(() => { locating.current = initialLocationPending; }, [initialLocationPending]);
  useEffect(() => {
    eligibility.current = eligible;
    updateActivity.current?.(isAppForeground());
  }, [eligible]);
  const onIdle = useCallback((viewport: Viewport) => { lastViewport.current = viewport; controller.current?.idle(viewport); }, []);
  const onMove = useCallback((viewport?: Viewport) => controller.current?.move(viewport), []);
  const metroBounds = useMemo(() => snapshot.index ? metroManilaBounds(snapshot.index) : undefined, [snapshot.index]);
  const locationCity = location?.city;
  const locationProvince = location?.province;
  const target = useMemo(() => snapshot.index && locationProvince !== undefined
    ? mapAreaForLocation(snapshot.index, { city: locationCity ?? '', province: locationProvince }) : null,
  [snapshot.index, locationCity, locationProvince]);
  const userCity = userLocation?.city;
  const userProvince = userLocation?.province;
  const userArea = useMemo(() => snapshot.index && userCity && userProvince
    ? mapAreaForLocation(snapshot.index, { city: userCity, province: userProvince }) : undefined,
    [snapshot.index, userCity, userProvince]);
  const latitude = userCoordinates?.latitude;
  const longitude = userCoordinates?.longitude;
  const indexBounds = snapshot.index?.bbox;
  const blocked = locationPermission === 'blocked';
  const userPoint = useMemo((): Point | null => {
    if (blocked || latitude === undefined || longitude === undefined || !indexBounds) return null;
    const point: Point = [longitude, latitude];
    return inBox(point, indexBounds) ? point : null;
  }, [blocked, latitude, longitude, indexBounds]);
  const canLocate = !!userPoint;
  const manualCity = manualLocation?.city;
  const manualProvince = manualLocation?.province;
  const manualArea = useMemo(() => snapshot.index && manualCity && manualProvince
    ? mapAreaForLocation(snapshot.index, { city: manualCity, province: manualProvince }) : null,
  [snapshot.index, manualCity, manualProvince]);
  const getDirections = async (station: Station) => {
    cancelDirections();
    if (!routingConfigured) {
      setDirections({ stationId: station.id, message: 'In-app directions are unavailable in this build.' });
      return;
    }
    const request = new AbortController();
    directionsRequest.current = request;
    setDirections({ stationId: station.id, loading: true, message: 'Getting driving directions…' });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      let origin = userPoint;
      if (!origin) {
        const position = !blocked && (userCoordinates ?? await requestLocation());
        if (directionsRequest.current !== request) return;
        if (!position) {
          setDirections({ stationId: station.id, message: 'Allow location access in your browser or device settings to get directions.' });
          return;
        }
        origin = [position.longitude, position.latitude];
        if (!indexBounds || !inBox(origin, indexBounds)) {
          setDirections({ stationId: station.id, message: 'Your location is outside the Philippine map coverage.' });
          return;
        }
      }
      timeout = setTimeout(() => request.abort(), 15000);
      const route = await fetchDrivingRoute(origin, [station.lng, station.lat], request.signal);
      if (directionsRequest.current === request) setDirections({ stationId: station.id, route });
    } catch {
      if (directionsRequest.current === request) {
        setDirections({ stationId: station.id, message: timeout === undefined
          ? 'Your location is unavailable. Check Location Services and try again.'
          : 'No driving route could be loaded. Try again or open Google Maps.' });
      }
    } finally {
      clearTimeout(timeout);
      if (directionsRequest.current === request) directionsRequest.current = null;
    }
  };
  const route: DrivingRoute | undefined = blocked ? undefined : directions?.route;
  const requestedLocation = locationRequest?.point === userPoint ? locationRequest : null;
  const positionView = requestedLocation?.mode === 'position';
  const cityBounds = positionView ? undefined : userArea?.bbox;
  const locationFocus = useMemo((): LocationFocus | null => userPoint && ({
    center: cityBounds ? boundsCenter(cityBounds) : userPoint,
    zoom: positionView ? 16 : 12,
    areaBounds: cityBounds,
    animate: !!requestedLocation,
  }), [userPoint, requestedLocation, positionView, cityBounds]);
  const viewport = snapshot.viewport;
  const hasViewport = !!viewport;
  useEffect(() => {
    if (!eligible || !hasViewport) return;
    const timeout = setTimeout(() => setShowStationCredit(false), 5000);
    return () => clearTimeout(timeout);
  }, [eligible, hasViewport]);
  const focusLocation = useCallback((mode: 'city' | 'position') => {
    if (!userPoint) return false;
    setLocationHelp(null);
    clearSelection();
    setLocationRequest({ point: userPoint, mode });
    onReturnToLocation?.();
    return true;
  }, [userPoint, clearSelection, onReturnToLocation]);
  const returnToLocation = useCallback(() => focusLocation('city'), [focusLocation]);
  const zoomFocus = zoomCommand?.location === locationFocus ? zoomCommand.focus : null;
  const targetId = target?.id;
  const focusStation = useCallback((station: StationMarker, cityId: string) => {
    if (!snapshot.index || !authenticated || stationPriceSource?.cityId !== cityId) return false;
    setMapSelection({ id: cityId, targetId });
    setZoomCommand({ location: locationFocus, focus: { center: [station.lng, station.lat], zoom: MAX_ZOOM, animate: true } });
    openStation(station);
    return true;
  }, [snapshot.index, authenticated, stationPriceSource?.cityId, targetId, locationFocus, openStation]);
  useImperativeHandle(ref, () => ({ refresh, clearSelection, focusStation }),
    [refresh, clearSelection, focusStation]);
  const waitingForLocation = initialLocationPending && !canLocate && !target;
  const defaultCityId = !waitingForLocation && !canLocate && metroBounds ? snapshot.index?.defaultCityId : undefined;
  const showLocationControl = !!snapshot.index && !waitingForLocation;
  const selectionOverride = mapSelection && mapSelection.targetId === targetId ? mapSelection : null;
  const selected = selectionOverride?.id ?? (selectionOverride?.id === null && defaultCityId ? defaultCityId : targetId) ?? defaultCityId ?? null;
  const browsingOtherArea = selected !== null && selected !== userArea?.id;
  const locationActive = !browsingOtherArea && !!(locationFocus && viewport && inBox(locationFocus.center, viewport.bounds));
  const defaultCityView = !canLocate && !manualArea && !!defaultCityId && selected === defaultCityId;
  const cityBoundsForControl = manualArea?.bbox ?? metroBounds;
  const cityCenter = canLocate ? locationFocus?.center : cityBoundsForControl && boundsCenter(cityBoundsForControl);
  const viewportCenter = viewport && boundsCenter(viewport.bounds);
  const centeredOnCity = !!(cityCenter && viewport && viewportCenter &&
    Math.abs(cityCenter[0] - viewportCenter[0]) <= (viewport.bounds[2] - viewport.bounds[0]) / 8 &&
    Math.abs(cityCenter[1] - viewportCenter[1]) <= (viewport.bounds[3] - viewport.bounds[1]) / 8);
  const cityViewActive = defaultCityView ? !viewport || centeredOnCity : !positionView && centeredOnCity &&
    (canLocate ? !browsingOtherArea : selected === manualArea?.id);
  const cityViewDisabled = !canLocate && (manualArea ? !viewport : !defaultCityId);
  const centerOnMetroManila = () => {
    if (!snapshot.index || !viewport || !metroBounds) return;
    openStation(null);
    setMapSelection({ id: null, targetId });
    setZoomCommand({ location: locationFocus, focus: defaultMapCamera(snapshot.index, viewport, metroBounds) });
  };
  const web = Platform.OS === 'web';
  const permissionNote = web
    ? 'Allow Location in your browser’s site settings, then reload.'
    : 'Allow location access in your device settings, then refresh.';
  const needsPermission = !canLocate && !userCoordinates && locationPermission !== 'granted';
  const positionLabel = blocked ? 'Location blocked' : needsPermission ? 'Allow location' : 'My location';
  const myLocationDisabled = !canLocate && !blocked && (!!userCoordinates || !!locationBusy || !onRequestLocation);
  const myLocationActive = locationActive && positionView;
  const source = stationPriceSource?.cityId === selected ? stationPriceSource : undefined;
  const lookup = useMemo(() => stationPriceLookup(source?.prices ?? []), [source?.prices]);
  const openStationFromMap = useCallback((station: StationMarker) => {
    if (station.count === 1) {
      setZoomCommand({ location: locationFocus, focus: {
        center: [station.lng, station.lat], zoom: Math.max(viewport?.zoom ?? 0, 17), animate: true,
      } });
    }
    openStation(station);
  }, [locationFocus, viewport?.zoom, openStation]);
  const stationPricing = useMemo<StationPricing | undefined>(() => selected
    ? { source: authenticated ? source : undefined, lookup, selection: stationDetails, open: openStationFromMap }
    : undefined, [selected, authenticated, source, lookup, stationDetails, openStationFromMap]);
  useEffect(() => {
    controller.current?.select(selected);
  }, [selected]);
  const onSelect = useCallback((id: string, zoomToArea = false) => {
    setZoomCommand(null);
    openStation(null);
    setMapSelection({ id, targetId });
    if (!snapshot.index || !snapshot.viewport) return;
    const area = mapAreas(snapshot.index, mapLevel(snapshot.index, snapshot.viewport)).find(value => value.id === id);
    if (!area) return;
    if (zoomToArea) {
      const { width, height } = snapshot.viewport;
      setZoomCommand({ location: locationFocus, areaId: id, focus: {
        center: boundsCenter(area.bbox), zoom: fitZoom(area.bbox, width, height, 36), animate: true,
      } });
    }
    if (!authenticated) return;
    const city = !area.id.includes(':') ? area.members[0] : undefined;
    const known = locationForMapArea(area, locations);
    if (city) {
      onLocationChange?.(known ?? { city: city.name.replace(/^(City|Municipality) of /i, ''),
        province: city.regionId === '1300000000' ? 'Metro Manila' : city.groupName }, city.id);
    } else if (area.id.startsWith('province:')) {
      onLocationChange?.(known ?? { city: '', province: area.name, scope: 'province' });
    }
  }, [authenticated, snapshot.index, snapshot.viewport, locations, onLocationChange, targetId, openStation, locationFocus]);
  const level = snapshot.index && snapshot.viewport ? mapLevel(snapshot.index, snapshot.viewport) : metroBounds ? 'city' : 'country';
  const noPrices = authenticated && !snapshot.loading && !snapshot.error && snapshot.prices.size > 0 &&
    [...snapshot.prices.values()].every(price => price.status === 'unavailable');
  const updatingMap = !!snapshot.index && snapshot.loading && !foregroundRefreshing;
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 900;
  const compactLevelButtons = width < 560;
  const narrow = width < 360;
  const mapReady = !!snapshot.index && !snapshot.loading;
  const citySearchOpen = citySearchButton?.accessibilityState?.expanded;
  const searchForeground = compactLevelButtons ? (web ? WebHeaderAccent : searchOrange) : searchInk;
  // Leave room for a scaled label above the active level indicator.
  const levelButtonHeight = Math.max(44, Math.ceil(20 * fontScale) + 14);
  const levelButtonSize = { height: levelButtonHeight };
  const searchButton = citySearchButton && <Pressable {...citySearchButton} accessibilityRole="button"
    aria-expanded={citySearchOpen}
    style={({ pressed, hovered }) => [styles.citySearchButton, levelButtonSize,
      compactLevelButtons && styles.compactCitySearchButton,
      (pressed || hovered) && (compactLevelButtons ? styles.compactSearchHover : styles.searchHover),
      citySearchButton.disabled && styles.levelButtonDisabled]}>
    <AppIcon name="search" color={searchForeground} />
    {!compactLevelButtons && <ThemedText type="smallBold" numberOfLines={1}
      style={{ color: searchForeground }}>Search</ThemedText>}
  </Pressable>;
  return <View style={styles.wrapper}>
    <View style={[styles.toolbar, wide && styles.wideToolbar]}>
      {!citySearchOpen && <View style={[styles.toolbarHeading, wide && styles.wideToolbarHeading]}>
        <View style={styles.titleRow}>
          <ThemedText accessibilityRole="header" aria-level={2} style={[styles.title, web && styles.webText]}>Fuel map</ThemedText>
          {!wide && searchButton}
        </View>
        {!canLocate && metroBounds && snapshot.viewport && <Pressable accessibilityRole="button" style={styles.metroButton}
          onPress={centerOnMetroManila}>
          <ThemedText type="smallBold" style={styles.metroButtonText}>Center on Metro Manila</ThemedText>
        </Pressable>}
      </View>}
      <View style={[styles.toolbarControls, wide && styles.wideToolbarControls, citySearchOpen && styles.searchRow]}>
        {citySearchOpen ? citySearchInput : <ScrollView id="map-level-tabs" horizontal showsHorizontalScrollIndicator={!wide}
          style={[styles.levelPill, web && styles.webLevelPill, wide && styles.wideLevelScroller]}
          contentContainerStyle={[styles.levelButtons, compactLevelButtons && styles.compactLevelButtons]}
          accessibilityLabel="Map geographic levels">
          {mapLevelButtons.map(item => <Pressable key={item.level} accessibilityRole="button"
            accessibilityLabel={`Show ${item.label.toLowerCase()}`} accessibilityHint={`Zoom the map to ${levelNames[item.level].toLowerCase()} level.`}
            aria-pressed={!!snapshot.viewport && level === item.level}
            accessibilityState={{ selected: !!snapshot.viewport && level === item.level, disabled: !snapshot.index || !snapshot.viewport }}
            disabled={!snapshot.index || !snapshot.viewport}
            onPress={() => {
              if (!snapshot.index || !snapshot.viewport) return;
              openStation(null);
              setZoomCommand({ location: locationFocus, focus: {
                zoom: zoomForLevel(snapshot.index, snapshot.viewport, item.level),
                ...(item.level === 'country' ? { center: cameraCenter(snapshot.index.bbox) } : {}),
              } });
            }}
            style={({ hovered, pressed }) => [styles.levelButton, levelButtonSize, !wide && styles.fillLevelButton, compactLevelButtons && styles.compactLevelButton,
              (hovered || pressed) && (web ? styles.webLevelButtonActive : styles.levelButtonHover),
              !!snapshot.viewport && level === item.level && (web ? styles.webLevelButtonActive : styles.levelButtonSelected),
              !snapshot.viewport && styles.levelButtonDisabled]}>
            <ThemedText type="smallBold" numberOfLines={1}
              style={[compactLevelButtons && styles.compactLevelButtonText, web && styles.webText,
                !web && !!snapshot.viewport && level === item.level && styles.levelButtonTextSelected]}>
              {compactLevelButtons && item.level === 'island' ? 'Islands' : narrow && item.level === 'country' ? 'Country' : item.label}
            </ThemedText>
            {!!snapshot.viewport && level === item.level && <View style={[styles.levelIndicator, web && styles.webLevelIndicator]} />}
          </Pressable>)}
        </ScrollView>}
        {(wide || citySearchOpen) && searchButton}
      </View>
    </View>
    {children}
    {showMapCredits && <Pressable accessibilityRole="button" accessibilityState={{ expanded: showCredits }}
      onPress={() => setShowCredits(value => !value)}>
      <ThemedText type="small" themeColor="textSecondary">Map credits {showCredits ? '↑' : '↓'}</ThemedText>
    </Pressable>}
    {showMapCredits && showCredits && <View style={styles.credits}>
      <Pressable accessibilityRole="link" accessibilityLabel="Boundary source and license" onPress={() => void Linking.openURL('https://github.com/faeldon/philippines-json-maps')}>
        <ThemedText style={styles.attribution}>Boundaries: NAMRIA / PSA through OCHA COD-AB · CC BY 3.0 IGO · James Faeldon · MIT. GasPriceApp regrouped city boundaries, normalized ring orientation, and merged and simplified area outlines.</ThemedText>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://creativecommons.org/licenses/by/3.0/igo/legalcode')}>
        <ThemedText style={styles.attribution}>Boundary license ↗</ThemedText>
      </Pressable>
      <ThemedText style={styles.attribution}>Location lookup uses Geoapify and OpenStreetMap contributors.</ThemedText>
    </View>}
    {!authenticated && !authLoading && <ThemedText type="small" style={web && styles.webText}>Tap Reconnect above to load city prices.</ThemedText>}
    {snapshot.error && <View style={styles.error}><ThemedText type="small" accessibilityRole="alert" style={web && styles.webText}>{snapshot.error}</ThemedText>
      <Pressable accessibilityRole="button" onPress={() => controller.current?.retry()} style={styles.retry}><ThemedText type="smallBold">Retry</ThemedText></Pressable></View>}
    <View style={[styles.canvas, wide && styles.wideCanvas]}>
      {snapshot.index && !waitingForLocation ? <MapRenderer snapshot={snapshot} selected={selected} userPoint={userPoint ?? route?.origin} route={route}
        stationPricing={stationPricing} showsTraffic={trafficEnabled && hasViewport && mapActive}
        focusBounds={(zoomFocus && target?.id === zoomCommand?.areaId) ||
          (canLocate && target?.id === userArea?.id) ? undefined : target?.bbox}
        locationFocus={locationFocus} zoomFocus={zoomFocus} metroBounds={metroBounds} locationControlWidth={locationControlWidth}
        active={mapActive} onMove={onMove} onIdle={onIdle} onSelect={onSelect} /> :
        <View style={styles.initial}><ActivityIndicator /><ThemedText>{waitingForLocation && authenticated ? 'Finding your area…' : 'Loading Philippine map…'}</ThemedText></View>}
      {showLocationControl && <View style={styles.locationControls}
        onLayout={event => setLocationControlWidth(event.nativeEvent.layout.width)}>
        <Pressable accessibilityRole="button" accessibilityLabel="My city"
          accessibilityHint={canLocate || manualArea ? 'Fit the map to your city.'
            : 'Return to the default Manila view.'}
          accessibilityState={{ selected: cityViewActive, disabled: cityViewDisabled }}
          disabled={cityViewDisabled}
          onPress={() => {
            if (returnToLocation()) return;
            if (manualArea && viewport) {
              clearSelection();
              setMapSelection({ id: manualArea.id, targetId });
              setZoomCommand({ location: locationFocus, focus: { center: boundsCenter(manualArea.bbox),
                zoom: fitZoom(manualArea.bbox, viewport.width, viewport.height, 36), animate: true } });
              return;
            }
            if (!manualArea) centerOnMetroManila();
          }}
          style={({ pressed }) => [styles.locationButton, compactLevelButtons && styles.compactLocationButton, cityViewActive && styles.locationButtonActive,
            cityViewDisabled && styles.locationButtonDisabled, pressed && styles.locationButtonPressed]}>
          <View style={compactLevelButtons && styles.compactLocationIcon}>
            <AppIcon name="map" color={cityViewActive ? locationIconColors.selected : locationIconColors.idle} />
          </View>
          <ThemedText type="smallBold" numberOfLines={1}
            style={[styles.locationButtonText, compactLevelButtons && styles.compactLocationText]}>My city</ThemedText>
        </Pressable>
        <View style={styles.locationDivider} />
        <Pressable accessibilityRole="button" accessibilityLabel={positionLabel}
          aria-expanded={blocked ? locationHelp === 'blocked' : undefined}
          accessibilityHint={blocked ? 'Show how to restore location access.' : canLocate ? 'Zoom in on your detected position.'
            : needsPermission ? 'Ask for access to your location.' : 'Find your current position.'}
          accessibilityState={{ selected: myLocationActive, disabled: myLocationDisabled, expanded: blocked ? locationHelp === 'blocked' : undefined }}
          disabled={myLocationDisabled}
          onPress={() => {
            if (myLocationDisabled || focusLocation('position')) return;
            if (blocked) {
              setLocationHelp(current => current === 'blocked' ? null : 'blocked');
              return;
            }
            setLocationHelp('request');
            onRequestLocation?.();
          }}
          style={({ pressed }) => [styles.locationButton, compactLevelButtons && styles.compactLocationButton, myLocationActive && styles.locationButtonActive,
            myLocationDisabled && styles.locationButtonDisabled, pressed && styles.locationButtonPressed]}>
          <View style={compactLevelButtons && styles.compactLocationIcon}>
            {myLocationActive && <LocationPulse active={mapActive} color={locationIconColors.selected} />}
            <AppIcon name="location-pin" color={myLocationActive ? locationIconColors.selected : locationIconColors.idle} />
          </View>
          <ThemedText type="smallBold" numberOfLines={1}
            style={[styles.locationButtonText, compactLevelButtons && styles.compactLocationText, blocked && styles.locationButtonMuted]}>{positionLabel}</ThemedText>
        </Pressable>
        <View style={styles.locationDivider} />
        <Pressable accessibilityRole="switch" accessibilityLabel="Traffic"
          accessibilityHint="Show current traffic on nearby roads."
          aria-checked={trafficEnabled}
          accessibilityState={{ checked: trafficEnabled, disabled: !hasViewport }} disabled={!hasViewport}
          onPress={() => setTrafficEnabled(value => !value)}
          style={({ pressed }) => [styles.locationButton, compactLevelButtons && styles.compactLocationButton, styles.trafficButton, trafficEnabled && styles.locationButtonActive,
            !hasViewport && styles.locationButtonDisabled, pressed && styles.locationButtonPressed]}>
          <ThemedText type="smallBold" numberOfLines={1}
            style={[styles.locationButtonText, compactLevelButtons && styles.compactLocationText, trafficEnabled && styles.levelButtonTextSelected]}>Traffic</ThemedText>
        </Pressable>
      </View>}
      {showLocationControl && blocked && locationHelp === 'blocked' && <View style={styles.locationHelp}>
        <ThemedText type="small" style={styles.locationButtonText} accessibilityLiveRegion="polite">{permissionNote}</ThemedText>
      </View>}
      {selected && stationDetails && (level === 'city' || directions) &&
        <StationPriceDetails key={stationDetails.id} station={stationDetails} source={authenticated ? source : undefined} lookup={lookup} directions={directions}
          getDirections={getDirections} close={() => openStation(null)} />}
    </View>
    {!canLocate && !blocked && locationHelp === 'request' && <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText} accessibilityLiveRegion="polite">
      {userCoordinates ? 'Your location is outside the Philippine map coverage.' : locationNote}
    </ThemedText>}
    <View style={styles.footer}>
      <View style={styles.status} accessibilityLiveRegion="polite">
        {updatingMap && <View style={styles.loading}>
          <ActivityIndicator size="small" />
          <ThemedText type="small" style={web && styles.webText}>Updating map…</ThemedText>
        </View>}
        {mapReady && (snapshot.viewport && noPrices ? <ThemedText type="small" style={web && styles.webText}>
          No city reports in this view in the last 30 days.
        </ThemedText> : <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}>
          {levelNames[level]} · Zoom or choose a level
        </ThemedText>)}
      </View>
      {showStationCredit ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}>
        <ThemedText style={[styles.attribution, web && styles.webMutedText]}>Fuel stations © OpenStreetMap contributors · ODbL</ThemedText>
      </Pressable> : <Pressable accessibilityRole="button" onPress={() => setShowStationCredit(true)}>
        <ThemedText style={[styles.attribution, web && styles.webMutedText]}>Station credits</ThemedText>
      </Pressable>}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  toolbar: { gap: 9 },
  wideToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toolbarHeading: { gap: 8 },
  wideToolbarHeading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', flexShrink: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  webText: { color: WebHeaderText },
  webMutedText: { color: WebHeaderMutedText },
  toolbarControls: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  wideToolbarControls: { maxWidth: '76%' },
  searchRow: { width: '100%', maxWidth: '100%' },
  citySearchButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    minWidth: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: searchOrange },
  compactCitySearchButton: { paddingHorizontal: 0, borderWidth: 1, borderColor: searchOrange, backgroundColor: 'rgba(255, 138, 61, 0.12)' },
  searchHover: { backgroundColor: '#FFA365' },
  compactSearchHover: { backgroundColor: 'rgba(255, 138, 61, 0.22)' },
  wideLevelScroller: { flexGrow: 0, flexShrink: 1 },
  levelPill: { backgroundColor: 'rgba(8, 15, 26, 0.34)', borderRadius: 999, borderWidth: 1,
    borderColor: 'rgba(170, 186, 205, 0.25)', boxShadow: '0px 3px 10px rgba(0, 0, 0, 0.15)' },
  webLevelPill: { backgroundColor: 'rgba(255, 255, 255, 0.65)', borderColor: 'rgba(27, 52, 90, 0.16)',
    boxShadow: '0px 3px 10px rgba(27, 52, 90, 0.10)' },
  levelButtons: { flexGrow: 1, flexDirection: 'row', gap: 3, padding: 2 },
  compactLevelButtons: { gap: 2 },
  levelButton: { paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999, justifyContent: 'center', alignItems: 'center' },
  fillLevelButton: { flexGrow: 1 },
  compactLevelButton: { minWidth: 44, paddingHorizontal: 2 },
  compactLevelButtonText: { fontSize: 11, lineHeight: 16 },
  levelButtonHover: { backgroundColor: colors.raised },
  levelButtonSelected: { backgroundColor: 'rgba(155, 203, 255, 0.10)' },
  levelIndicator: { position: 'absolute', bottom: 4, left: 12, right: 12, height: 2, borderRadius: 1, backgroundColor: colors.accent },
  webLevelButtonActive: { backgroundColor: 'rgba(27, 52, 90, 0.08)' },
  webLevelIndicator: { backgroundColor: WebHeaderAccent },
  levelButtonTextSelected: { color: colors.accent }, levelButtonDisabled: { opacity: 0.5 },
  metroButton: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 8, justifyContent: 'center', borderRadius: 10,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.raised },
  metroButtonText: { fontSize: 12 },
  locationControls: { position: 'absolute', left: locationControl.left, top: locationControl.top,
    maxWidth: '94%', flexDirection: 'row', alignItems: 'center',
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(170, 186, 205, 0.4)', backgroundColor: 'rgba(17, 27, 38, 0.90)',
    paddingHorizontal: 3, boxShadow: '0px 4px 14px rgba(10, 18, 30, 0.24)', zIndex: 20 },
  locationDivider: { width: 1, height: 20, backgroundColor: 'rgba(170, 186, 205, 0.4)' },
  locationButton: { minWidth: locationControl.height, height: locationControl.height - 2, flexDirection: 'row', flexShrink: 1, gap: 6,
    borderRadius: 999, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  locationButtonText: { color: '#F0F4FA', flexShrink: 1, fontSize: 13 },
  compactLocationButton: { paddingHorizontal: 4, gap: 3 },
  compactLocationIcon: { width: 16, alignItems: 'center', flexShrink: 0, transform: [{ scale: 0.75 }] },
  compactLocationText: { fontSize: 11 },
  trafficButton: { flexShrink: 0 },
  locationButtonMuted: { color: locationIconColors.idle },
  locationHelp: { position: 'absolute', top: locationControl.top + locationControl.height + locationControl.gap,
    left: locationControl.left, right: locationControl.left, maxWidth: 320, zIndex: 20,
    backgroundColor: colors.inset, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 10 },
  locationButtonActive: { backgroundColor: 'rgba(155, 203, 255, 0.12)' },
  locationButtonDisabled: { opacity: 0.6 },
  locationButtonPressed: { backgroundColor: colors.raised },
  wrapper: { gap: 10 },
  canvas: { height: 500, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.inset },
  wideCanvas: { height: 550 },
  initial: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }, credits: { gap: 8 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { gap: 6 },
  retry: { alignSelf: 'flex-start', padding: 10, borderRadius: 8, backgroundColor: colors.raised },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 },
  status: { minWidth: 0, flexShrink: 1 },
  attribution: { color: colors.muted, fontSize: 10, lineHeight: 15 },
});
