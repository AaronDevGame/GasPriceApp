import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useIsFocused } from 'expo-router';
import { Image } from 'expo-image';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';

import { useAuth } from '@/auth/auth-provider';
import { isAppForeground, subscribeToAppVisibility } from '@/auth/foreground';
import { AppIcon } from '@/components/app-icon';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderMutedText, WebHeaderText } from '@/constants/theme';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';
import { areaBoundaries } from './area-boundaries';
import { MapController } from './controller';
import { mapCache } from './cache';
import { fetchDrivingRoute, routeRanks, routingConfigured, type DrivingRoute } from './driving-route';
import MapRenderer from './map-renderer';
import NearbyFuelComparison from './nearby-fuel-comparison';
import { cheapestDriveLimitKm, findCheapestNearby } from './nearby-fuel';
import { LocationPulse } from './location-pulse';
import { LocationSearchShimmer } from './location-search-shimmer';
import { locationControl } from './mobile-city-labels';
import { StationPriceDetails, type StationDirectionsState } from './station-price-cards';
import { estimatedStationSource, stationPinOpensDetails, stationPriceLookup, type StationPricing, type StationPriceSource } from './station-prices';
import { cityForStation, expandStationGroup, stationClusterZoom, type Station, type StationExpansion, type StationMarker } from './stations';
import { areaCamera, areaIdentity, defaultMapCamera, levelNames, mapAreas, mapLevel, mapLevelButtons, metroManilaBounds, nextMapLevel, provinceBrowseBounds, provinceBrowseId, viewportAreas, zoomForLevel, type MapArea, type MapDrillDown, type MapLevel } from './hierarchy';
import { AREA_FIT_PADDING, boundsCenter, cameraCenter, fitZoom, inBox, MAX_ZOOM } from './geometry';
import { mapAreaForLocation, locationForCity, locationForMapArea } from '@/fuel/selection';
import type { LocationPermission } from '@/fuel/location-error';
import { requestLocation } from '@/fuel/location';
import type { Coordinates, DoePriceLocation } from '@/fuel/api';
import type { LocationFocus, MapSnapshot, Point, Viewport, ZoomFocus } from './types';

const empty: MapSnapshot = { index: null, cities: [], features: [], prices: new Map(), pendingPriceIds: new Set(),
  viewport: null, loading: true, detail: false, error: null };
const showMapCredits = false;
const sparkle: number = require('@/assets/images/branding/ai-sparkle.svg');
const trafficStreetZoom = 14;
const areaHighlightDuration = 260;
type TrafficMode = 'off' | 'waiting-for-street-zoom' | 'on';
const positionViewKey = 'gaspriceapp.map-my-location';

function initialTrafficMode(): TrafficMode {
  if (Platform.OS === 'web') {
    try {
      if (localStorage.getItem(positionViewKey) === '1') return 'waiting-for-street-zoom';
    } catch { /* The map can still use the location for this visit. */ }
  }
  return 'off';
}

function rememberPositionView(enabled: boolean) {
  if (Platform.OS !== 'web') return;
  try {
    if (enabled) localStorage.setItem(positionViewKey, '1');
    else localStorage.removeItem(positionViewKey);
  } catch { /* The map can still use the location for this visit. */ }
}
type CheapestSearch = { scope: string; loading?: boolean; message?: string; result?: Awaited<ReturnType<typeof findCheapestNearby>> };
type MapZoomCommand = { focus: ZoomFocus; location: LocationFocus | null; areaId?: string; expansion?: StationExpansion };
type AreaView = { focus: ZoomFocus; drillDown: MapDrillDown };
const locationIconColors = { selected: colors.accent, idle: colors.muted };
export type FuelMapHandle = {
  refresh(): Promise<void>;
  clearSelection(): void;
  focusStation(station: StationMarker, cityId: string): boolean;
};

export default function FuelMap({ ref, foregroundRefreshing = false, onForegroundRefreshChange, location, manualLocation, userLocation, userCoordinates, onReturnToLocation, onRequestLocation, locationPermission, locationNote, locationBusy, locations = [], onLocationChange, onAreaSelectionChange, active = true, initialLocationPending = false, stationPriceSource, onMapLayout, onNearbyStationFocus }: {
  location?: DoePriceLocation | null;
  manualLocation?: DoePriceLocation | null;
  userCoordinates?: Coordinates | null;
  userLocation?: DoePriceLocation | null;
  stationPriceSource?: StationPriceSource;
  onMapLayout?(event: LayoutChangeEvent): void;
  onNearbyStationFocus?(): void;
  onReturnToLocation?(): void;
  onRequestLocation?(onLocated: () => void): void;
  locationPermission?: LocationPermission;
  locationNote?: string;
  locationBusy?: boolean;
  locations?: DoePriceLocation[];
  onLocationChange?(location: DoePriceLocation, cityId?: string): void;
  onAreaSelectionChange?(area: MapArea | null): void;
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
  const [trafficMode, setTrafficMode] = useState<TrafficMode>(initialTrafficMode);
  const [snapshot, setSnapshot] = useState(empty);
  const [locationControlWidth, setLocationControlWidth] = useState(0);
  const [mapSelection, setMapSelection] = useState<{ id: string | null; targetId: string | undefined; cardLevel?: MapLevel } | null>(null);
  const [zoomCommand, setCameraCommand] = useState<MapZoomCommand | null>(null);
  const [areaZoomId, setAreaZoomId] = useState<string>();
  const areaZoom = useRef<{ command: MapZoomCommand; drillDown?: MapDrillDown; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const lastAreaViews = useRef<Partial<Record<MapLevel, AreaView>>>({});
  const cancelAreaZoom = useCallback(() => {
    clearTimeout(areaZoom.current?.timer);
    areaZoom.current = null;
    setAreaZoomId(undefined);
  }, []);
  const setZoomCommand = useCallback((command: MapZoomCommand | null) => {
    cancelAreaZoom();
    setCameraCommand(command);
  }, [cancelAreaZoom]);
  const beginAreaZoom = useCallback((command: MapZoomCommand, drillDown?: MapDrillDown, delay = 0) => {
    setZoomCommand(null);
    areaZoom.current = { command, drillDown,
      ...(delay ? { timer: setTimeout(() => setCameraCommand(command), delay) } : {}) };
    setAreaZoomId(command.areaId);
    if (!delay) setCameraCommand(command);
  }, [setZoomCommand]);
  useEffect(() => cancelAreaZoom, [cancelAreaZoom]);
  const [locationRequest, setLocationRequest] = useState<{ point: Point; mode: 'city' | 'position'; animate: boolean } | null>(null);
  const [locationHelp, setLocationHelp] = useState<'request' | 'blocked' | null>(null);
  const [stationDetails, setStationDetails] = useState<StationMarker | null>(null);
  const [nearbyStationPrice, setNearbyStationPrice] = useState<{ source: StationPriceSource; playerId: string }>();
  const [directions, setDirections] = useState<StationDirectionsState | null>(null);
  const directionsRequest = useRef<AbortController | null>(null);
  const [savedCheapestSearch, setCheapestSearch] = useState<CheapestSearch | null>(null);
  const cheapestRequest = useRef<AbortController | null>(null);
  const cancelCheapest = useCallback(() => {
    cheapestRequest.current?.abort();
    cheapestRequest.current = null;
  }, []);
  const clearCheapest = useCallback(() => {
    cancelCheapest();
    setCheapestSearch(null);
  }, [cancelCheapest]);
  const cancelDirections = useCallback(() => {
    directionsRequest.current?.abort();
    directionsRequest.current = null;
  }, []);
  useEffect(() => cancelDirections, [cancelDirections]);
  const openStation = useCallback((station: StationMarker | null, nearbyPrice?: StationPriceSource) => {
    clearCheapest();
    cancelDirections();
    setDirections(null);
    setStationDetails(station);
    setNearbyStationPrice(nearbyPrice && { source: nearbyPrice, playerId: String(session?.playerId) });
  }, [clearCheapest, cancelDirections, session?.playerId]);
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
  const resetSelection = useCallback(() => {
    controller.current?.setDrillDown();
    setMapSelection(null);
    onAreaSelectionChange?.(null);
    setZoomCommand(null);
    openStation(null);
  }, [openStation, setZoomCommand, onAreaSelectionChange]);
  const leavePositionView = useCallback(() => {
    setTrafficMode('off');
    rememberPositionView(false);
  }, []);
  const clearSelection = useCallback(() => {
    leavePositionView();
    resetSelection();
  }, [leavePositionView, resetSelection]);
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
      if (!eligibility.current || !visible) cancelAreaZoom();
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
  }, [refresh, onForegroundRefreshChange, cancelAreaZoom]);
  useEffect(() => {
    authState.current = authenticated;
    controller.current?.setAuthenticated(authenticated);
  }, [authenticated]);
  useEffect(() => { locating.current = initialLocationPending; }, [initialLocationPending]);
  useEffect(() => {
    eligibility.current = eligible;
    updateActivity.current?.(isAppForeground());
  }, [eligible]);
  const updateTrafficZoom = useCallback((zoom: number) => {
    setTrafficMode(mode => {
      if (mode === 'waiting-for-street-zoom' && zoom > trafficStreetZoom) return 'on';
      if (mode === 'on' && zoom <= trafficStreetZoom) return 'waiting-for-street-zoom';
      return mode;
    });
  }, []);
  const onIdle = useCallback((viewport: Viewport, focus?: ZoomFocus | null) => {
    lastViewport.current = viewport;
    updateTrafficZoom(viewport.zoom);
    const transition = areaZoom.current;
    if (transition) {
      if (focus !== transition.command.focus) return;
      cancelAreaZoom();
      const center = focus.center;
      // An interrupted camera move keeps the previous drill-down path.
      const { drillDown } = transition;
      if (drillDown && center && inBox(center, viewport.bounds) && Math.abs(viewport.zoom - focus.zoom) < 0.25) {
        if (drillDown.parentId && drillDown.level !== 'city') lastAreaViews.current[drillDown.level] = { focus, drillDown };
        if (drillDown.parentLevel === 'country') setMapSelection(null);
        controller.current?.setDrillDown(drillDown, viewport);
        return;
      }
    }
    controller.current?.idle(viewport);
  }, [updateTrafficZoom, cancelAreaZoom]);
  const onMove = useCallback((viewport?: Viewport) => {
    if (viewport) updateTrafficZoom(viewport.zoom);
    if (!areaZoom.current) controller.current?.move(viewport);
  }, [updateTrafficZoom]);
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
  const canFindCheapest = authenticated && locationPermission === 'granted' && canLocate && routingConfigured;
  const cheapestScope = canFindCheapest ? `${session?.playerId}:${snapshot.index?.version}` : '';
  const cheapestSearch = savedCheapestSearch?.scope === cheapestScope ? savedCheapestSearch : null;
  if (savedCheapestSearch && !cheapestSearch) setCheapestSearch(null);
  useEffect(() => cancelCheapest, [cheapestScope, cancelCheapest]);
  const rankedResults = cheapestSearch?.result;
  const findCheapest = async () => {
    if (!mapActive || !canFindCheapest || !userPoint || !snapshot.index || cheapestRequest.current) return;
    openStation(null);
    setZoomCommand(null);
    const request = new AbortController();
    cheapestRequest.current = request;
    setCheapestSearch({ scope: cheapestScope, loading: true });
    const timeout = setTimeout(() => {
      cancelCheapest();
      setCheapestSearch({ scope: cheapestScope, message: 'The nearby search timed out. Try again.' });
    }, 35000);
    request.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const result = await findCheapestNearby(snapshot.index, userPoint, request.signal, stationPriceSource);
      if (cheapestRequest.current !== request) return;
      setCheapestSearch({ scope: cheapestScope, result });
    } catch {
      if (cheapestRequest.current === request) {
        setCheapestSearch({ scope: cheapestScope, message: 'Nearby stations could not be loaded. Try again.' });
      }
    } finally {
      clearTimeout(timeout);
      if (cheapestRequest.current === request) cheapestRequest.current = null;
    }
  };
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
  // A browser reload or manual refresh can provide a new fix while My location is selected.
  if (userPoint && locationRequest?.point !== userPoint && trafficMode !== 'off' && !manualLocation) {
    setLocationRequest({ point: userPoint, mode: 'position', animate: false });
  }
  const requestedLocation = locationRequest?.point === userPoint ? locationRequest : null;
  const positionView = requestedLocation?.mode === 'position';
  const cityBounds = positionView ? undefined : userArea?.bbox;
  const locationFocus = useMemo((): LocationFocus | null => userPoint && ({
    center: cityBounds ? boundsCenter(cityBounds) : userPoint,
    zoom: positionView ? 16 : 12,
    areaBounds: cityBounds,
    animate: requestedLocation?.animate ?? false,
  }), [userPoint, requestedLocation, positionView, cityBounds]);
  useEffect(() => {
    if (areaZoom.current && areaZoom.current.command.location !== locationFocus) cancelAreaZoom();
  }, [locationFocus, cancelAreaZoom]);
  const viewport = snapshot.viewport;
  const hasViewport = !!viewport;
  const getMapCenter = () => {
    const settled = lastViewport.current ?? viewport;
    return settled ? boundsCenter(settled.bounds) : null;
  };
  useEffect(() => {
    if (!eligible || !hasViewport) return;
    const timeout = setTimeout(() => setShowStationCredit(false), 5000);
    return () => clearTimeout(timeout);
  }, [eligible, hasViewport]);
  const focusLocation = useCallback((mode: 'city' | 'position') => {
    if (!userPoint) return false;
    setLocationHelp(null);
    resetSelection();
    if (mode === 'position') {
      // Low-zoom animation frames should not cancel the request before it reaches street scale.
      setTrafficMode((lastViewport.current?.zoom ?? 0) > trafficStreetZoom ? 'on' : 'waiting-for-street-zoom');
      rememberPositionView(true);
    } else {
      leavePositionView();
    }
    setLocationRequest({ point: userPoint, mode, animate: true });
    onReturnToLocation?.();
    return true;
  }, [userPoint, resetSelection, leavePositionView, onReturnToLocation]);
  const returnToLocation = useCallback(() => focusLocation('city'), [focusLocation]);
  const zoomFocus = zoomCommand?.location === locationFocus ? zoomCommand.focus : null;
  const stationExpansion = zoomFocus ? zoomCommand?.expansion : undefined;
  const targetId = target?.id;
  const focusStation = useCallback((station: StationMarker, cityId: string) => {
    if (!snapshot.index || !authenticated || stationPriceSource?.cityId !== cityId) return false;
    controller.current?.setDrillDown();
    setMapSelection({ id: cityId, targetId });
    onAreaSelectionChange?.(null);
    setZoomCommand({ location: locationFocus, focus: { center: [station.lng, station.lat], zoom: MAX_ZOOM, animate: true } });
    openStation(station);
    return true;
  }, [snapshot.index, authenticated, stationPriceSource?.cityId, targetId, locationFocus, openStation, setZoomCommand, onAreaSelectionChange]);
  useImperativeHandle(ref, () => ({ refresh, clearSelection, focusStation }),
    [refresh, clearSelection, focusStation]);
  const waitingForLocation = initialLocationPending && !canLocate && !target;
  const defaultCityId = !waitingForLocation && !canLocate && metroBounds ? snapshot.index?.defaultCityId : undefined;
  const showLocationControl = !!snapshot.index && !waitingForLocation;
  const selectionOverride = mapSelection && (mapSelection.targetId === targetId ||
    (mapSelection.cardLevel && mapSelection.id === targetId)) ? mapSelection : null;
  const selected = selectionOverride?.id ?? (selectionOverride?.id === null && defaultCityId ? defaultCityId : targetId) ?? defaultCityId ?? null;
  const cardLevel = selectionOverride?.cardLevel;
  const version = snapshot.index?.version;
  // The current level's polygons can exclude the selected area once its card opens the next level.
  const selectionOutline = cardLevel && selected && version && !snapshot.features.some(feature => feature.id === selected)
    ? cardLevel === 'city' ? mapCache.feature(selected, version) : areaBoundaries(cardLevel, version)?.get(selected)
    : undefined;
  const browsingOtherArea = selected !== null && selected !== userArea?.id;
  const locationActive = !browsingOtherArea && !!(locationFocus && viewport && inBox(locationFocus.center, viewport.bounds));
  const defaultCityView = !canLocate && !manualArea && !!defaultCityId && selected === defaultCityId;
  const defaultCity = useMemo(() => snapshot.index?.cities.find(city => city.id === defaultCityId), [snapshot.index, defaultCityId]);
  const fallbackCity = manualArea ?? defaultCity;
  const cityCenter = canLocate ? locationFocus?.center : fallbackCity && boundsCenter(fallbackCity.bbox);
  const viewportCenter = viewport && boundsCenter(viewport.bounds);
  const isCenteredOn = (point?: Point) => !!(point && viewport && viewportCenter &&
    Math.abs(point[0] - viewportCenter[0]) <= (viewport.bounds[2] - viewport.bounds[0]) / 8 &&
    Math.abs(point[1] - viewportCenter[1]) <= (viewport.bounds[3] - viewport.bounds[1]) / 8);
  const centeredOnCity = isCenteredOn(cityCenter);
  const centeredOnMetro = isCenteredOn(metroBounds && boundsCenter(metroBounds));
  const cityViewActive = defaultCityView ? centeredOnCity || centeredOnMetro : !positionView && centeredOnCity &&
    (canLocate ? !browsingOtherArea : selected === manualArea?.id);
  const cityViewDisabled = !canLocate && (manualArea ? !viewport : !defaultCityId);
  const centerOnMetroManila = () => {
    if (!snapshot.index || !viewport || !metroBounds) return;
    leavePositionView();
    controller.current?.setDrillDown();
    openStation(null);
    setMapSelection({ id: null, targetId });
    onAreaSelectionChange?.(null);
    setZoomCommand({ location: locationFocus, focus: defaultMapCamera(snapshot.index, viewport, metroBounds) });
  };
  const web = Platform.OS === 'web';
  const permissionNote = web
    ? 'Allow Location in your browser’s site settings, then reload.'
    : 'Allow location access in your device settings, then refresh.';
  const needsPermission = !canLocate && !userCoordinates && locationPermission !== 'granted';
  const positionLabel = blocked ? 'Location blocked' : needsPermission ? 'Allow location' : 'My location';
  const myLocationDisabled = !canLocate && !blocked && (!!userCoordinates || !!locationBusy || !onRequestLocation);
  const hideAreaBoundaries = positionView && !selectionOverride && !manualArea;
  const myLocationActive = locationActive && hideAreaBoundaries;
  const lookup = useMemo(() => stationPriceLookup([]), []);
  const priceFor = useMemo(() => {
    const matches = new Map<string, StationPriceSource | undefined>();
    return (station: Station) => {
      if (!authenticated) return undefined;
      if (matches.has(station.id)) return matches.get(station.id);
      const city = cityForStation(station, snapshot.cities, id => mapCache.feature(id, snapshot.index?.version));
      const source = city && (stationPriceSource?.cityId === city.id
        ? stationPriceSource : estimatedStationSource(snapshot.prices.get(city.id)));
      matches.set(station.id, source);
      return source;
    };
  }, [authenticated, snapshot.cities, snapshot.index?.version, snapshot.prices, stationPriceSource]);
  const focusStationPin = useCallback((station: StationMarker, zoom: number) => {
    setZoomCommand({ location: locationFocus, focus: {
      center: [station.lng, station.lat], zoom: Math.max(zoom, 17), animate: true,
    }, expansion: stationExpansion?.pins.includes(station) ? stationExpansion : undefined });
  }, [locationFocus, stationExpansion, setZoomCommand]);
  const onStationPinPress = (station: StationMarker, view: Viewport) => {
    if (station.count === 1) {
      focusStationPin(station, view.zoom);
      openStation(station);
    } else if (!stationPinOpensDetails(station)) {
      const expansion = expandStationGroup(station, view);
      setZoomCommand({ location: locationFocus, expansion, focus: {
        center: expansion?.center ?? [station.lng, station.lat], zoom: expansion?.zoom ?? stationClusterZoom(view.zoom),
        animate: true,
      } });
      if (station.count <= 3) openStation(null);
    } else {
      openStation(station);
    }
  };
  const openNearbyStation = (station: StationMarker, price?: StationPriceSource) => {
    if (station.count === 1) focusStationPin(station, viewport?.zoom ?? 0);
    openStation(station, price);
    onNearbyStationFocus?.();
  };
  const detailsPriceFor = authenticated && nearbyStationPrice?.playerId === String(session?.playerId)
    ? () => nearbyStationPrice.source : priceFor;
  const stationPricing = useMemo<StationPricing>(() => ({
    priceFor, lookup, selection: stationDetails, open: openStation,
  }), [priceFor, lookup, stationDetails, openStation]);
  useEffect(() => {
    controller.current?.select(selected);
  }, [selected]);
  const onAreaPress = useCallback((id: string) => {
    cancelAreaZoom();
    setMapSelection({ id, targetId });
  }, [cancelAreaZoom, targetId]);
  const onSelect = useCallback((id: string) => {
    if (!snapshot.index || !snapshot.viewport) return;
    const parentLevel = mapLevel(snapshot.index, snapshot.viewport, snapshot.drillDown);
    const area = viewportAreas(snapshot.index, snapshot.viewport, snapshot.drillDown).find(value => value.id === id);
    if (!area) return;
    leavePositionView();
    openStation(null);
    setMapSelection({ id, targetId, cardLevel: parentLevel === 'country' ? undefined : parentLevel });
    onAreaSelectionChange?.(area);
    const regionWithoutProvinces = parentLevel === 'region' && area.members.every(city => !city.provinceId);
    const level = regionWithoutProvinces ? 'city' : nextMapLevel(parentLevel);
    const bbox = parentLevel === 'province' ? provinceBrowseBounds(snapshot.index, area) : area.bbox;
    const camera = areaCamera({ id, bbox }, snapshot.viewport, regionWithoutProvinces ? 'province' : parentLevel);
    const provinceBrowse = parentLevel === 'city' && snapshot.drillDown?.parentLevel === 'province' &&
      snapshot.drillDown.parentId && !snapshot.drillDown.cityFocused ? snapshot.drillDown : undefined;
    const zoom = provinceBrowse ? Math.max(camera.zoom, provinceBrowse.zoom + 0.5) : camera.zoom;
    const focus = { ...camera, zoom, animate: true };
    const drillDown = level ? { parentId: id, parentLevel, parentZoom: snapshot.viewport.zoom, level, zoom: focus.zoom }
      : snapshot.drillDown?.level === 'city' && !snapshot.drillDown.cityFocused
        ? { ...snapshot.drillDown, cityFocused: true } : undefined;
    beginAreaZoom({ location: locationFocus, areaId: id, focus }, drillDown, areaHighlightDuration);
    if (!authenticated) return;
    const city = !area.id.includes(':') ? area.members[0] : undefined;
    const known = locationForMapArea(area, locations);
    if (city) {
      onLocationChange?.(known ?? locationForCity(city), city.id);
    } else if (area.id.startsWith('province:')) {
      onLocationChange?.(known ?? { city: '', province: area.members[0].groupName, scope: 'province' });
    }
  }, [authenticated, snapshot.index, snapshot.viewport, snapshot.drillDown, locations, onLocationChange, targetId, openStation, locationFocus, leavePositionView, beginAreaZoom, onAreaSelectionChange]);
  const level = snapshot.index && snapshot.viewport ? mapLevel(snapshot.index, snapshot.viewport, snapshot.drillDown) : 'country';
  const navigateToLevel = (nextLevel: MapLevel) => {
    const { index, viewport } = snapshot;
    if (!index || !viewport) return;
    leavePositionView();
    openStation(null);
    setMapSelection(null);
    onAreaSelectionChange?.(null);
    if (nextLevel === 'province' || nextLevel === 'city') {
      const devicePoint = locationPermission === 'granted' ? userPoint : null;
      const deviceCity = devicePoint ? userArea?.members[0] : undefined;
      const city = devicePoint ? deviceCity : index.cities.find(city => city.id === index.defaultCityId);
      const province = nextLevel === 'province' && deviceCity
        ? mapAreas(index, 'province').find(area => area.id === provinceBrowseId(deviceCity)) : undefined;
      const parentLevel = nextLevel === 'province' ? 'region' : 'province';
      const levelZoom = zoomForLevel(index, viewport, nextLevel);
      const region = nextLevel === 'province' && deviceCity?.provinceId
        ? mapAreas(index, 'region').find(area => area.id === areaIdentity(deviceCity, 'region')[0]) : undefined;
      // Keep nearby province cards in view on compact and desktop maps.
      const provinceZoomCap = viewport.width >= 900 ? 7.2 : viewport.width < 560 ? 7.46 : levelZoom;
      const provinceZoom = Math.min(levelZoom - 0.65, provinceZoomCap);
      const focus = {
        center: province ? boundsCenter(province.bbox)
          : city ? boundsCenter(city.bbox) : devicePoint ?? cameraCenter(index.bbox),
        // Use a whole zoom level for Cities so providers agree on the starting scale.
        zoom: nextLevel === 'city' ? Math.round(levelZoom)
          : region ? Math.min(provinceZoom, areaCamera(region, viewport, 'region').zoom) : provinceZoom,
        animate: true,
      };
      const drillDown: MapDrillDown = { parentLevel, parentZoom: viewport.zoom, level: nextLevel, zoom: focus.zoom };
      if (viewportCenter && Math.abs(focus.zoom - viewport.zoom) < 0.01 &&
        Math.abs(focus.center[0] - viewportCenter[0]) < 0.00001 && Math.abs(focus.center[1] - viewportCenter[1]) < 0.00001) {
        setZoomCommand(null);
        controller.current?.setDrillDown(drillDown);
      } else {
        beginAreaZoom({ location: locationFocus, focus }, drillDown);
      }
      return;
    }
    const openLevelView = ({ focus, drillDown }: AreaView) => {
      // Keep the zoom band for the card's framing while allowing areas across the country.
      beginAreaZoom({ location: locationFocus, areaId: drillDown.parentId, focus: { ...focus } },
        { ...drillDown, parentId: undefined });
    };
    const parentLevel = mapLevelButtons[mapLevelButtons.findIndex(item => item.level === nextLevel) - 1]?.level;
    if (parentLevel) {
      const parents = mapAreas(index, parentLevel);
      const selectedParent = parents.find(area => area.id === selected);
      const saved = lastAreaViews.current[nextLevel];
      if (saved && parents.some(area => area.id === saved.drillDown.parentId) && (!selectedParent || selectedParent.id === saved.drillDown.parentId)) {
        openLevelView(saved);
        return;
      }
      const city = target?.members[0] ?? userArea?.members[0] ?? index.cities.find(city => city.id === index.defaultCityId);
      const parentId = city && areaIdentity(city, parentLevel)[0];
      const parent = selectedParent ?? parents.find(area => area.id === parentId) ??
        parents.find(area => viewportCenter && inBox(viewportCenter, area.bbox));
      const browseParent = parent ?? parents[0];
      if (browseParent) {
        const parentZoom = level === parentLevel ? viewport.zoom : zoomForLevel(index, viewport, parentLevel);
        const focus = { ...areaCamera(browseParent, { ...viewport, zoom: parentZoom }, parentLevel), animate: true };
        openLevelView({ focus, drillDown: { parentId: browseParent.id, parentLevel, parentZoom, level: nextLevel, zoom: focus.zoom } });
        return;
      }
    }
    controller.current?.setDrillDown();
    setZoomCommand({ location: locationFocus, focus: {
      zoom: zoomForLevel(index, viewport, nextLevel),
      ...(nextLevel === 'country' ? { center: cameraCenter(index.bbox) } : {}),
    } });
  };
  const metroButtonDisabled = selected !== null && selected !== defaultCityId && !selected.includes(':');
  const metroButtonActive = defaultCityView && centeredOnMetro && level === 'city';
  const noPrices = authenticated && !snapshot.loading && !snapshot.error && snapshot.prices.size > 0 &&
    [...snapshot.prices.values()].every(price => price.status === 'unavailable');
  const updatingMap = !!snapshot.index && snapshot.loading && !foregroundRefreshing;
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 900;
  const compactLevelButtons = width < 560;
  const narrow = width < 360;
  const mapReady = !!snapshot.index && !snapshot.loading;
  // Keep room for scaled geographic labels.
  const levelButtonHeight = Math.max(44, Math.ceil(20 * fontScale) + 14);
  const levelButtonSize = { height: levelButtonHeight };
  return <>
  <View style={styles.wrapper} onLayout={onMapLayout}>
    <View style={[styles.toolbar, wide && styles.wideToolbar]}>
      <View style={[styles.toolbarHeading, wide && styles.wideToolbarHeading]}>
        <ThemedText accessibilityRole="header" aria-level={2} style={[styles.title, web && styles.webText]}>Fuel map</ThemedText>
        {!canLocate && metroBounds && snapshot.viewport && <View
          style={[pill.frame, web ? pill.webFrame : styles.nativeLevelPill, pill.items, styles.metroButtonFrame]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Center on Metro Manila"
            accessibilityState={{ selected: metroButtonActive, disabled: metroButtonDisabled }}
            disabled={metroButtonDisabled} onPress={centerOnMetroManila}
            style={({ hovered, pressed }) => [pill.item,
              !metroButtonDisabled && (hovered || pressed) && (web ? pill.webItemActive : styles.levelButtonHover),
              metroButtonActive && (web ? pill.webItemSelected : styles.levelButtonSelected),
              metroButtonDisabled && styles.levelButtonDisabled]}>
            <ThemedText type="smallBold" style={[styles.metroButtonLabel, web && pill.webLabel,
              !web && metroButtonActive && styles.levelButtonTextSelected]}>Center on Metro Manila</ThemedText>
            {!web && metroButtonActive && <View style={styles.nativeLevelIndicator} />}
          </Pressable>
        </View>}
      </View>
      <View style={[styles.toolbarControls, wide && styles.wideToolbarControls]}>
        <View
          style={[pill.frame, web ? pill.webFrame : styles.nativeLevelPill, pill.items, styles.levelPill, !wide && styles.fullWidthLevelPill]}>
          <ScrollView id="map-level-tabs" horizontal showsHorizontalScrollIndicator={!wide}
            style={wide ? styles.wideLevelScroller : styles.fillLevelScroller}
            contentContainerStyle={[pill.items, styles.levelButtons, compactLevelButtons && styles.compactLevelButtons]}
            accessibilityLabel="Map geographic levels">
            {mapLevelButtons.map(item => <Pressable key={item.level} accessibilityRole="button"
              accessibilityLabel={`Show ${item.label.toLowerCase()}`} accessibilityHint={`Zoom the map to ${levelNames[item.level].toLowerCase()} level.`}
              aria-pressed={!!snapshot.viewport && level === item.level}
              accessibilityState={{ selected: !!snapshot.viewport && level === item.level, disabled: !snapshot.index || !snapshot.viewport }}
              disabled={!snapshot.index || !snapshot.viewport}
              onPress={() => navigateToLevel(item.level)}
              style={({ hovered, pressed }) => [pill.item, levelButtonSize, !wide && styles.fillLevelButton, compactLevelButtons && styles.compactLevelButton,
                (hovered || pressed) && (web ? pill.webItemActive : styles.levelButtonHover),
                !!snapshot.viewport && level === item.level && (web ? pill.webItemSelected : styles.levelButtonSelected),
                !snapshot.viewport && styles.levelButtonDisabled]}>
              <ThemedText type="smallBold" numberOfLines={1}
                style={[compactLevelButtons && styles.compactLevelButtonText, web && pill.webLabel,
                  !web && !!snapshot.viewport && level === item.level && styles.levelButtonTextSelected]}>
                {compactLevelButtons && item.level === 'island' ? 'Islands' : narrow && item.level === 'country' ? 'Country' : item.label}
              </ThemedText>
              {!web && !!snapshot.viewport && level === item.level && <View style={styles.nativeLevelIndicator} />}
            </Pressable>)}
          </ScrollView>
        </View>
      </View>
    </View>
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
    {canFindCheapest && <View style={styles.cheapestActions}>
      <Pressable accessibilityRole="button" accessibilityHint={`Find up to three Gasoline 91 stations within a ${cheapestDriveLimitKm} km drive.`}
        accessibilityState={{ disabled: !!cheapestSearch?.loading, busy: !!cheapestSearch?.loading }}
        disabled={cheapestSearch?.loading} onPress={findCheapest}
        style={({ pressed }) => [styles.cheapestButton, pressed && styles.cheapestButtonPressed]}>
        <Image source={sparkle} tintColor={colors.accent} style={styles.sparkle} accessible={false} />
        <ThemedText type="smallBold" style={styles.cheapestButtonText}>Find cheapest nearby</ThemedText>
      </Pressable>
      {cheapestSearch && <Pressable accessibilityRole="button" onPress={clearCheapest} style={styles.clearRanked}>
        <ThemedText type="smallBold" style={web && styles.webText}>{cheapestSearch.loading ? 'Cancel' : 'Clear'}</ThemedText>
      </Pressable>}
      <View accessibilityLiveRegion="polite" style={styles.cheapestFeedback}>
        {cheapestSearch?.loading && <ThemedText type="small" style={web && styles.webMutedText}>Checking prices and driving routes…</ThemedText>}
        {!!cheapestSearch?.message && <ThemedText type="small" style={web && styles.webText}>{cheapestSearch.message}</ThemedText>}
        {rankedResults && <ThemedText type="small" style={web && styles.webMutedText}>
          {rankedResults.stations.length === 0 ? `No priced stations within a ${cheapestDriveLimitKm} km drive.` :
            `${rankedResults.stations.length} ${rankedResults.stations.length === 1 ? 'station' : 'stations'} found`}
        </ThemedText>}
      </View>
    </View>}
    <View style={[styles.canvas, wide && styles.wideCanvas]}>
      {snapshot.index && !waitingForLocation ? <MapRenderer snapshot={snapshot} selected={selected} userPoint={userPoint ?? route?.origin} route={route}
        rankedRoutes={rankedResults?.stations.length ? rankedResults : undefined}
        stationPricing={stationPricing} stationExpansion={stationExpansion} onStationPinPress={onStationPinPress}
        hideAreaBoundaries={hideAreaBoundaries} showsTraffic={trafficMode === 'on' && positionView && hasViewport && mapActive && !manualArea}
        areaZooming={!!areaZoomId}
        outlineOnlySelection={!!cardLevel && !areaZoomId} selectionOutline={selectionOutline}
        focusBounds={(target && (target.id === areaZoomId || (zoomFocus && target.id === zoomCommand?.areaId))) ||
          (canLocate && target?.id === userArea?.id) ? undefined : target?.bbox}
        locationFocus={locationFocus} zoomFocus={zoomFocus} locationControlWidth={locationControlWidth}
        active={mapActive} onMove={onMove} onIdle={onIdle} onAreaPress={onAreaPress} onSelect={onSelect} onCameraGesture={cancelAreaZoom} /> :
        <View style={styles.initial} accessibilityLiveRegion="polite">
          <LocationSearchShimmer active={mapActive} viewportWidth={width} />
          <ThemedText>{waitingForLocation ? 'Finding your area…' : 'Loading map…'}</ThemedText>
        </View>}
      {snapshot.index && viewport && !waitingForLocation && <View style={styles.zoomReadout} pointerEvents="none">
        <ThemedText type="smallBold" style={styles.zoomReadoutText}>{`Zoom ${viewport.zoom.toFixed(2)}`}</ThemedText>
      </View>}
      {showLocationControl && <View style={styles.locationControls}
        onLayout={event => setLocationControlWidth(event.nativeEvent.layout.width)}>
        <Pressable accessibilityRole="button" accessibilityLabel="My city"
          accessibilityHint={canLocate || manualArea ? 'Fit the map to your city.'
            : 'Fit the map to the City of Manila.'}
          accessibilityState={{ selected: cityViewActive, disabled: cityViewDisabled }}
          disabled={cityViewDisabled}
          onPress={() => {
            if (returnToLocation()) return;
            if (fallbackCity && viewport) {
              clearSelection();
              setMapSelection({ id: fallbackCity.id, targetId });
              setZoomCommand({ location: locationFocus, areaId: fallbackCity.id, focus: { center: boundsCenter(fallbackCity.bbox),
                zoom: fitZoom(fallbackCity.bbox, viewport.width, viewport.height, AREA_FIT_PADDING), animate: true } });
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
            onRequestLocation?.(resetSelection);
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
      </View>}
      {showLocationControl && blocked && locationHelp === 'blocked' && <View style={styles.locationHelp}>
        <ThemedText type="small" style={styles.locationButtonText} accessibilityLiveRegion="polite">{permissionNote}</ThemedText>
      </View>}
      {stationDetails && (level === 'city' || directions) &&
        <StationPriceDetails key={stationDetails.id} station={stationDetails} priceFor={detailsPriceFor} lookup={lookup} directions={directions}
          getDirections={getDirections} close={() => openStation(null)} />}
    </View>
    {rankedResults && (rankedResults.stations.length > 0 || rankedResults.incomplete) && <View style={styles.rankedPanel}>
      <ThemedText type="smallBold">Gasoline 91 · Within {cheapestDriveLimitKm} km by car</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">Closest branch per company · City and brand prices</ThemedText>
      {rankedResults.stations.map(({ station, source, price, distanceMeters, route }, index) => {
        const { label, color } = routeRanks[index];
        return <Pressable key={station.id} accessibilityRole="button" style={styles.rankedRow}
          onPress={() => openNearbyStation(station, source)}>
          <View style={[styles.rankBadge, { backgroundColor: color }]}>
            <ThemedText type="smallBold" style={styles.rankText}>{label}</ThemedText>
          </View>
          <View style={styles.rankedStation}>
            <ThemedText type="smallBold">{station.name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {`${(distanceMeters / 1000).toFixed(1)} km drive · ${source.label}${route ? '' : ' · Route unavailable'}`}
            </ThemedText>
          </View>
          <ThemedText type="smallBold">From ₱{price.toFixed(2)}/L</ThemedText>
        </Pressable>;
      })}
      {rankedResults.incomplete && <ThemedText type="small" themeColor="textSecondary">Some city prices could not load.</ThemedText>}
      {!!rankedResults.stations.length && <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.geoapify.com/')}>
        <ThemedText type="small" themeColor="textSecondary">Routes by Geoapify · © OpenStreetMap contributors</ThemedText>
      </Pressable>}
    </View>}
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
  </View>
  {authenticated && mapActive && snapshot.index && hasViewport && <NearbyFuelComparison
    key={`${session?.playerId}:${snapshot.index.version}:${!!userPoint}`} index={snapshot.index}
    userPoint={userPoint} getMapCenter={getMapCenter} currentSource={stationPriceSource} openStation={openNearbyStation} />}
  </>;
}
const styles = StyleSheet.create({
  toolbar: { gap: 9 },
  wideToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toolbarHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wideToolbarHeading: { flexWrap: 'wrap', flexShrink: 1 },
  title: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  webText: { color: WebHeaderText },
  webMutedText: { color: WebHeaderMutedText },
  toolbarControls: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  wideToolbarControls: { maxWidth: '76%' },
  levelPill: { flexShrink: 1, minWidth: 0, alignItems: 'center' },
  fullWidthLevelPill: { width: '100%' },
  wideLevelScroller: { flexGrow: 0, flexShrink: 1 },
  fillLevelScroller: { flex: 1, minWidth: 0 },
  nativeLevelPill: { backgroundColor: 'rgba(8, 15, 26, 0.34)',
    borderColor: 'rgba(170, 186, 205, 0.25)', boxShadow: '0px 3px 10px rgba(0, 0, 0, 0.15)' },
  levelButtons: { flexGrow: 1, padding: 0 },
  compactLevelButtons: { gap: 2 },
  fillLevelButton: { flexGrow: 1 },
  compactLevelButton: { minWidth: 44, paddingHorizontal: 2 },
  compactLevelButtonText: { fontSize: 11, lineHeight: 16 },
  levelButtonHover: { backgroundColor: colors.raised },
  levelButtonSelected: { backgroundColor: 'rgba(155, 203, 255, 0.10)' },
  nativeLevelIndicator: { position: 'absolute', bottom: 4, left: 12, right: 12, height: 2, borderRadius: 1, backgroundColor: colors.accent },
  levelButtonTextSelected: { color: colors.accent }, levelButtonDisabled: { opacity: 0.5 },
  metroButtonFrame: { flexShrink: 1 },
  metroButtonLabel: { textAlign: 'center' },
  locationControls: { position: 'absolute', left: locationControl.left, top: locationControl.top,
    maxWidth: '94%', flexDirection: 'row', alignItems: 'center',
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(170, 186, 205, 0.4)', backgroundColor: 'rgba(17, 27, 38, 0.90)',
    paddingHorizontal: 3, boxShadow: '0px 4px 14px rgba(10, 18, 30, 0.24)', zIndex: 20 },
  zoomReadout: { position: 'absolute', top: locationControl.top, right: locationControl.left, zIndex: 20,
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(170, 186, 205, 0.4)', backgroundColor: 'rgba(17, 27, 38, 0.90)',
    paddingHorizontal: 8, paddingVertical: 3 },
  zoomReadoutText: { color: '#F0F4FA', fontSize: 11, fontVariant: ['tabular-nums'] },
  locationDivider: { width: 1, height: 20, backgroundColor: 'rgba(170, 186, 205, 0.4)' },
  locationButton: { minWidth: locationControl.height, height: locationControl.height - 2, flexDirection: 'row', flexShrink: 1, gap: 6,
    borderRadius: 999, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  locationButtonText: { color: '#F0F4FA', flexShrink: 1, fontSize: 13 },
  compactLocationButton: { paddingHorizontal: 4, gap: 3 },
  compactLocationIcon: { width: 16, alignItems: 'center', flexShrink: 0, transform: [{ scale: 0.75 }] },
  compactLocationText: { fontSize: 11 },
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
  initial: { flex: 1, alignItems: 'center', justifyContent: 'center' }, credits: { gap: 8 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { gap: 6 },
  retry: { alignSelf: 'flex-start', padding: 10, borderRadius: 8, backgroundColor: colors.raised },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 },
  cheapestActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  cheapestButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13,
    borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.inset },
  cheapestButtonPressed: { backgroundColor: colors.raised },
  cheapestButtonText: { color: colors.accent },
  sparkle: { width: 16, height: 16 },
  clearRanked: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  cheapestFeedback: { flexShrink: 1 },
  rankedPanel: { padding: 14, borderRadius: 12, backgroundColor: colors.panel, gap: 8 },
  rankedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rankedStation: { flex: 1 },
  rankBadge: { minWidth: 36, borderRadius: 12, alignItems: 'center', paddingHorizontal: 5, paddingVertical: 2 },
  rankText: { color: 'white' },
  status: { minWidth: 0, flexShrink: 1 },
  attribution: { color: colors.muted, fontSize: 10, lineHeight: 15 },
});
