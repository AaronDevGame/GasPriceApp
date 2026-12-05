import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Image } from 'expo-image';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import MapView, { Marker, Polygon, Polyline, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { fuelNozzles } from '@/fuel/nozzles';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { StationLogo } from '@/components/station-brand';

import { stationOverlayVisibility, stationPinBadge, stationPinImage, stationPinLabel, stationPinLayers, stationPinLayout, stationPinLogo, stationPinOverlaps, stationPinRectangle, stationPinSize } from './station-pin';
import { isSelectedStation, stationOverlayCandidates, stationPinPoint } from './stations';
import { StationPriceCards } from './station-price-cards';
import { stationHasCard, stationPairFrontId, stationPinTitle } from './station-prices';
import { AREA_FIT_PADDING, boundsCenter, cameraBounds, cameraCenter, fitZoom, inBox, intersects, MAP_CAMERA_DURATION_MS, MAX_ZOOM, polygons, project } from './geometry';
import { LocationPulse } from './location-pulse';
import { areaIdentity, defaultMapCamera, mapLevel, showMapStationCards, showMapStations } from './hierarchy';
import { edgeMarker, type MapLabel, mapLabelCard, mapLabelAppearance, mapLabelCoverage, mapLabelFontWeight, mapLabelFuelColors, mapLabelLayer, mapLabelPriceGap, mapLabelShimmer, mapLabels, placeFuelMapLabels } from './labels';
import { fuelMapAreas, fuelMapTheme } from './map-style';
import { mapRouteGeometry, rankedRoutePadding, routePadding, routeRanks } from './driving-route';
import { cityCardInset, cityPinDotSize, cityPinOutline } from './mobile-city-labels';
import type { Bounds, MapRendererProps, Point, Viewport } from './types';

const coordinate = ([longitude, latitude]: Point) => ({ latitude, longitude });
function ringBounds(ring: Point[]): Bounds {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lng, lat] of ring) {
    bounds[0] = Math.min(bounds[0], lng);
    bounds[1] = Math.min(bounds[1], lat);
    bounds[2] = Math.max(bounds[2], lng);
    bounds[3] = Math.max(bounds[3], lat);
  }
  return bounds;
}
export default function MapRenderer(props: MapRendererProps) {
  const [attempt, setAttempt] = useState(0);
  const configured = Constants.expoConfig?.extra?.fuelMap?.[Platform.OS === 'ios' ? 'iosConfigured' : 'androidConfigured'];
  if (!configured || (Platform.OS === 'ios' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient)) {
    return <View style={styles.unavailable}><Text style={styles.notice}>The map is not available in this build.</Text></View>;
  }
  return <NativeMap key={attempt} {...props} onRetry={() => setAttempt(value => value + 1)} />;
}
function NativeMap({ snapshot, selected, focusBounds, locationFocus, zoomFocus, metroBounds, locationControlWidth, showsTraffic, hideAreaBoundaries, areaZooming, outlineOnlySelection, selectionOutline, userPoint, route, rankedRoutes, stationPricing, stationExpansion, onStationPinPress, active, onMove, onIdle, onAreaPress, onSelect, onCameraGesture, onRetry }: MapRendererProps & { onRetry(): void }) {
  const theme = fuelMapTheme(useColorScheme());
  const index = snapshot.index!;
  const { width: screenWidth } = useWindowDimensions();
  const [hiddenCityCards, setHiddenCityCards] = useState(() => new Set<string>());
  const map = useRef<MapView | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [stationViewport, setStationViewport] = useState<Viewport | null>(null);
  const [liveBounds, setLiveBounds] = useState<Bounds | null>(null);
  const pendingBounds = useRef<Bounds | null>(null);
  const labelFrame = useRef<number | null>(null);
  const sequence = useRef(0);
  const initialized = useRef(false);
  const focusedZoom = useRef<MapRendererProps['zoomFocus']>(null);
  const focusedLocation = useRef<MapRendererProps['locationFocus']>(null);
  const focusedBounds = useRef<Bounds | null>(null);
  const routeGeometry = useMemo(() => mapRouteGeometry(route, rankedRoutes), [route, rankedRoutes]);
  const focusedRoute = useRef<typeof routeGeometry | undefined>(undefined);
  const routeSegments = useMemo(() => routeGeometry.segments.map(({ points, ...style }) => ({
    ...style, coordinates: points.map(coordinate),
  })), [routeGeometry]);
  const [failure, setFailure] = useState(false);
  const bounds = useMemo(() => cameraBounds(index.bbox), [index]);
  const initialBounds = metroBounds ?? index.bbox;
  const center = useMemo(() => metroBounds ? boundsCenter(metroBounds) : cameraCenter(index.bbox), [metroBounds, index]);
  const minZoom = size.width ? fitZoom(bounds, size.width, size.height, 0) : 0;
  const cancelLabelFrame = useCallback(() => {
    if (labelFrame.current !== null) cancelAnimationFrame(labelFrame.current);
    labelFrame.current = null;
  }, []);
  const start = useCallback((region: Region, details?: { isGesture?: boolean }) => {
    if (details?.isGesture) onCameraGesture?.();
    ++sequence.current;
    let viewport: Viewport | undefined;
    if (region.latitudeDelta > 0 && region.longitudeDelta > 0) {
      const halfWidth = region.longitudeDelta / 2, halfHeight = region.latitudeDelta / 2;
      pendingBounds.current = [region.longitude - halfWidth, region.latitude - halfHeight,
        region.longitude + halfWidth, region.latitude + halfHeight];
      labelFrame.current ??= requestAnimationFrame(() => {
        labelFrame.current = null;
        setLiveBounds(pendingBounds.current);
      });
      if (size.width && size.height) {
        viewport = { bounds: pendingBounds.current, zoom: fitZoom(pendingBounds.current, size.width, size.height, 0), ...size };
      }
    }
    onMove(viewport);
    const latitude = Math.max(bounds[1], Math.min(bounds[3], region.latitude));
    const longitude = Math.max(bounds[0], Math.min(bounds[2], region.longitude));
    // SDK 57 uses Fabric; the library's legacy setMapBoundaries can be a no-op there.
    // Enforce center bounds independently during movement, then verify camera/zoom at idle.
    if (Math.abs(latitude - region.latitude) > 0.00001 || Math.abs(longitude - region.longitude) > 0.00001) {
      map.current?.setCamera({ center: { latitude, longitude }, pitch: 0, heading: 0 });
    }
  }, [bounds, onCameraGesture, onMove, size]);
  const settle = useCallback(async () => {
    if (!map.current || !size.width) return;
    const ticket = ++sequence.current;
    const focus = focusedZoom.current;
    try {
      const [visible, camera] = await Promise.all([map.current.getMapBoundaries(), map.current.getCamera()]);
      if (ticket !== sequence.current) return;
      const latitude = Math.max(bounds[1], Math.min(bounds[3], camera.center.latitude));
      const longitude = Math.max(bounds[0], Math.min(bounds[2], camera.center.longitude));
      const zoom = Math.max(minZoom, Math.min(MAX_ZOOM, camera.zoom ?? minZoom));
      if (Math.abs(latitude - camera.center.latitude) > 0.00001 || Math.abs(longitude - camera.center.longitude) > 0.00001 ||
          Math.abs(zoom - (camera.zoom ?? zoom)) > 0.05) {
        map.current.setCamera({ center: { latitude, longitude }, zoom, pitch: 0, heading: 0 });
        return;
      }
      cancelLabelFrame();
      setFailure(false);
      const viewport: Viewport = { bounds: [visible.southWest.longitude, visible.southWest.latitude, visible.northEast.longitude, visible.northEast.latitude],
        zoom, ...size };
      setStationViewport(viewport);
      onIdle(viewport, focus);
      setLiveBounds(null);
    } catch { setFailure(true); }
  }, [bounds, minZoom, size, onIdle, cancelLabelFrame]);
  useEffect(() => {
    if (!ready || !size.width || !map.current) return;
    const frame = requestAnimationFrame(() => {
      try {
        // Google native bounds constrain the center; min zoom independently limits how far out users can browse.
        map.current?.setMapBoundaries(coordinate([bounds[2], bounds[3]]), coordinate([bounds[0], bounds[1]]));
        if (!initialized.current) {
          initialized.current = true;
          const camera = defaultMapCamera(index, size, metroBounds, locationFocus);
          map.current?.setCamera({ center: coordinate(camera.center), zoom: camera.zoom, pitch: 0, heading: 0 });
        }
        void settle();
      } catch { setFailure(true); }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, size, bounds, metroBounds, index, locationFocus, settle]);
  useEffect(() => {
    if (!focusBounds) { focusedBounds.current = null; return; }
    if (!ready || !size.width || active === false || focusedBounds.current === focusBounds) return;
    const frame = requestAnimationFrame(() => {
      const [longitude, latitude] = boundsCenter(focusBounds);
      map.current?.setCamera({ center: { latitude, longitude }, zoom: Math.min(MAX_ZOOM, fitZoom(focusBounds, size.width, size.height, AREA_FIT_PADDING)), pitch: 0, heading: 0 });
      focusedBounds.current = focusBounds;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, size, focusBounds, active]);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (!ready || !size.width || active === false || !locationFocus || focusedLocation.current === locationFocus) return;
    const frame = requestAnimationFrame(() => {
      const { center, zoom, areaBounds } = locationFocus;
      const camera = { center: coordinate(center),
        zoom: areaBounds ? fitZoom(areaBounds, size.width, size.height, AREA_FIT_PADDING) : zoom, pitch: 0, heading: 0 };
      if (locationFocus.animate && !reduceMotion) map.current?.animateCamera(camera, { duration: MAP_CAMERA_DURATION_MS });
      else map.current?.setCamera(camera);
      focusedLocation.current = locationFocus;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, size, locationFocus, active, reduceMotion]);
  useEffect(() => {
    if (!ready || !size.width || active === false || !zoomFocus || focusedZoom.current === zoomFocus) return;
    const frame = requestAnimationFrame(() => {
      const camera = { zoom: zoomFocus.zoom, ...(zoomFocus.center ? { center: coordinate(zoomFocus.center) } : {}) };
      focusedZoom.current = zoomFocus;
      const currentCenter = stationViewport && boundsCenter(stationViewport.bounds);
      if (stationViewport?.zoom === zoomFocus.zoom && (!zoomFocus.center ||
        (currentCenter && Math.abs(currentCenter[0] - zoomFocus.center[0]) < 0.00001 && Math.abs(currentCenter[1] - zoomFocus.center[1]) < 0.00001))) {
        void settle();
      } else if (zoomFocus.animate && !reduceMotion) map.current?.animateCamera(camera, { duration: MAP_CAMERA_DURATION_MS });
      else map.current?.setCamera(camera);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, size, zoomFocus, active, reduceMotion, stationViewport, settle]);
  useEffect(() => {
    if (!routeGeometry.points.length) { focusedRoute.current = undefined; return; }
    if (!ready || !size.width || active === false || focusedRoute.current === routeGeometry) return;
    const frame = requestAnimationFrame(() => {
      map.current?.fitToCoordinates(routeGeometry.points.map(coordinate),
        { edgePadding: rankedRoutes ? rankedRoutePadding : routePadding, animated: true });
      focusedRoute.current = routeGeometry;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, size, active, routeGeometry, rankedRoutes]);
  useEffect(() => () => { ++sequence.current; cancelLabelFrame(); }, [cancelLabelFrame]);
  useEffect(() => {
    if (ready) return;
    const timeout = setTimeout(() => setFailure(true), 25000);
    return () => clearTimeout(timeout);
  }, [ready]);
  const level = snapshot.viewport ? mapLevel(index, snapshot.viewport, snapshot.drillDown) : 'country';
  const ids = useMemo(() => new Map(index.cities.map(city => [city.id, areaIdentity(city, level)[0]])), [index, level]);
  const shapes = useMemo(() => {
    const features = selectionOutline ? [...snapshot.features, selectionOutline] : snapshot.features;
    return features.flatMap(feature => {
      const tappable = feature !== selectionOutline;
      const areaId = tappable ? ids.get(feature.id) ?? feature.id : feature.id;
      return polygons(feature.geometry).map((rings, part) => ({
        key: `${feature.id}:${part}`, areaId, tappable, hasOutline: areaId === feature.id, bbox: ringBounds(rings[0]),
        outer: rings[0].map(coordinate), holes: rings.slice(1).map(ring => ring.map(coordinate)),
      }));
    });
  }, [snapshot.features, selectionOutline, ids]);
  const stationView = useMemo(() => liveBounds && size.width && size.height
    ? { ...size, bounds: liveBounds, zoom: fitZoom(liveBounds, size.width, size.height, 0) }
    : stationViewport, [liveBounds, size, stationViewport]);
  const stationLevelView = areaZooming ? snapshot.viewport ?? stationView : stationView;
  const stations = useMemo(() => active !== false && stationView && stationLevelView && showMapStations(index, stationLevelView, snapshot.drillDown)
    ? stationOverlayCandidates(stationView, stationExpansion)
    : [], [active, index, stationView, stationLevelView, stationExpansion, snapshot.drillDown]);
  const showStationCards = snapshot.viewport && showMapStationCards(index, snapshot.viewport, snapshot.drillDown);
  const cardStations = useMemo(() => showStationCards ? stations.filter(stationHasCard) : [], [showStationCards, stations]);
  const priceMode = !!stationPricing && !!stationView && cardStations.some(station =>
    stationOverlayVisibility(stationPinRectangle(project(stationPinPoint(station), stationView),
      stationPinLayout(station)), stationView) !== 'outside');
  // Native Maps needs one overlay per separate island. Mount only the visible parts.
  const visibleBounds = snapshot.viewport?.bounds;
  const polygonOverlays = useMemo(() => shapes.filter(shape => visibleBounds && intersects(shape.bbox, visibleBounds)).map(shape => {
    const highlighted = shape.areaId === selected;
    const showBoundary = !hideAreaBoundaries && (shape.areaId !== 'country:PH' || highlighted);
    const area = highlighted ? (areaZooming ? fuelMapAreas.drilling :
      outlineOnlySelection ? fuelMapAreas.outline : fuelMapAreas.selected) : fuelMapAreas.neutral;
    const alpha = Math.round(area.opacity * 255).toString(16).padStart(2, '0');
    return <Polygon key={shape.key} coordinates={shape.outer} holes={shape.holes}
      tappable={shape.tappable} onPress={shape.tappable ? () => onAreaPress(shape.areaId) : undefined}
      strokeWidth={showBoundary && shape.hasOutline ? area.strokeWidth : 0}
      zIndex={highlighted ? 1 : 0} strokeColor={area.stroke} fillColor={showBoundary ? area.fill + alpha : 'transparent'} />;
  }), [shapes, visibleBounds, selected, hideAreaBoundaries, areaZooming, outlineOnlySelection, onAreaPress]);
  const candidates = useMemo(() => priceMode ? [] : mapLabels(snapshot, selected, size.width), [priceMode, snapshot, selected, size.width]);
  const labelViewport = snapshot.viewport && size.width && size.height
    ? (liveBounds && stationView) || { ...snapshot.viewport, ...size } : null;
  const userPosition = userPoint && labelViewport && inBox(userPoint, labelViewport.bounds)
    ? project(userPoint, labelViewport) : null;
  const [measurements, setMeasurements] = useState<ReadonlyMap<string, { key: string; width: number; height: number }>>(new Map());
  const measuredSizes = new Map<string, { width: number; height: number }>();
  const toMeasure: { label: MapLabel; key: string; borderWidth: number }[] = [];
  if (labelViewport) {
    for (const label of candidates) {
      const { borderWidth } = label.id === selected ? mapLabelAppearance.selected : mapLabelAppearance.neutral;
      const key = JSON.stringify([size.width, label.name, label.priceRows, label.coverage, label.pending, borderWidth]);
      const measured = measurements.get(label.id);
      if (measured?.key === key) measuredSizes.set(label.id, { width: measured.width, height: measured.height });
      else toMeasure.push({ label, key, borderWidth });
    }
  }
  const collisionHidden = new Set(hiddenCityCards);
  const positions = labelViewport ? placeFuelMapLabels({
    labels: candidates, viewport: labelViewport, projectPoint: point => project(point, labelViewport),
    level, compact: screenWidth < 900, selected, sizes: measuredSizes, locationControlWidth,
    hasZoomControl: Platform.OS === 'android', collisionHidden,
  }) : null;
  if (collisionHidden.size !== hiddenCityCards.size || [...collisionHidden].some(id => !hiddenCityCards.has(id))) {
    setHiddenCityCards(collisionHidden);
  }
  const labels = candidates.flatMap(label => {
    const position = positions?.get(label.id);
    return position ? [{ ...label, position }] : [];
  });
  const cityCards = level === 'city' ? labels.filter(({ position }) => !position.atEdge && !position.pin)
    .map(({ position }) => position) : [];
  const stationOverlays = stations.map(station => {
    const highlighted = isSelectedStation(station, stationPricing?.selection);
    const layout = stationPinLayout(station);
    if (stationView) {
      const point = project(stationPinPoint(station), stationView);
      const visibility = stationOverlayVisibility(stationPinRectangle(point, layout), stationView);
      if (visibility === 'outside' || (visibility === 'inside' && !highlighted && stationPinOverlaps(point, layout, cityCards))) {
        return null;
      }
    }
    const { width, height, anchor, badge } = layout;
    const pins = stationPinLayers(layout, stationPairFrontId(station, stationPricing));
    const isCluster = station.count > 1;
    const layered = pins.length > 0;
    return <Marker key={station.id}
      coordinate={coordinate(stationPinPoint(station))}
      accessibilityLabel={stationPinTitle(station)}
      anchor={{ x: anchor.x / width, y: anchor.y / height }}
      zIndex={highlighted ? 3 : station.pinPoint ? 2 : 1}
      onPress={() => { if (stationView) onStationPinPress(station, stationView); }}>
      <View style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {layered ? <>
          {pins.map(({ id, brand, x, y, angle }) => <View key={id}
            style={[styles.stationFanPin, { left: x, top: y, transform: [{ rotate: `${angle}deg` }] }]}>
            <Image source={stationPinImage(1, highlighted)} style={stationPinSize} />
            {brand && <View style={styles.stationLogoBackground}>
              <StationLogo {...brand} size={stationPinLogo.size} circular />
            </View>}
          </View>)}
          {isCluster && <View style={[styles.stationBadge, highlighted && styles.stationBadgeSelected,
            { top: badge.y, left: badge.x, transform: [{ translateX: '-50%' }] }]}>
            <Text allowFontScaling={false} style={styles.stationCount}>{station.count}</Text>
          </View>}
        </> : <>
          <Image source={stationPinImage(station.count, highlighted)} style={{ width, height }} />
          {isCluster && <View style={styles.stationLabel}>
            <Text allowFontScaling={false} style={styles.stationCount}>{station.count}</Text>
          </View>}
        </>}
      </View>
    </Marker>;
  });
  const shimmerOffset = useSharedValue(-100);
  const showShimmer = active !== false && !reduceMotion && labels.some(label =>
    label.pending && !label.position.pin);
  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${shimmerOffset.get()}%` as const }],
  }));
  useEffect(() => {
    if (!showShimmer) return;
    shimmerOffset.set(-100);
    shimmerOffset.set(withRepeat(withTiming(100, { duration: mapLabelShimmer.durationMs, easing: Easing.linear }), -1));
    return () => cancelAnimation(shimmerOffset);
  }, [showShimmer, shimmerOffset]);
  const renderContents = (label: MapLabel, edge: boolean) => {
    const highlighted = label.id === selected;
    const hasPrices = label.priceRows.length > 0;
    const pending = label.pending;
    const muted = !highlighted && !hasPrices && !pending;
    const textStyle = [styles.cardText, edge
      ? { fontSize: edgeMarker.fontSize, lineHeight: edgeMarker.lineHeight }
      : { fontSize: label.fontSize, lineHeight: mapLabelCard.lineHeight }];
    return <>
      <Text numberOfLines={edge ? 1 : undefined} allowFontScaling={false} style={[textStyle, styles.labelName, edge && styles.edgeName,
        muted && styles.unavailableText]}>{edge ? label.edgeName : label.name}</Text>
      {!pending && <>
        {hasPrices && <View style={edge ? styles.edgePrices : styles.priceColumns}>
          {label.priceRows.map(({ fuel, text, edgeText, fuelLabel }) => (
            <View key={fuel} style={edge ? [styles.edgeColumn, fuel === 'diesel' && styles.edgeDiesel] : styles.priceColumn}>
              {edge
                ? <Image source={fuelNozzles[fuel]} style={styles.edgeNozzle} contentFit="contain" accessible={false} />
                : <Text allowFontScaling={false} style={[textStyle, { color: mapLabelFuelColors[fuel] }]}>{fuelLabel}</Text>}
              <Text allowFontScaling={false} style={[textStyle, styles.price, !edge && styles.priceAmount]}>{edge ? edgeText : text}</Text>
            </View>
          ))}
        </View>}
        {!edge && !!label.coverage && <Text allowFontScaling={false} style={[textStyle, styles.labelStatus,
          muted && styles.unavailableText, hasPrices ? styles.coverage : styles.noReport]}>{label.coverage}</Text>}
      </>}
    </>;
  };
  return <View style={styles.fill} onLayout={event => {
    const { width, height } = event.nativeEvent.layout;
    setSize(old => old.width === width && old.height === height ? old : { width, height });
  }}>
    <MapView ref={map} provider={PROVIDER_GOOGLE} style={[styles.fill, { backgroundColor: theme.background }]}
      initialCamera={locationFocus ? { center: coordinate(locationFocus.center), zoom: locationFocus.zoom, pitch: 0, heading: 0 } : undefined}
      initialRegion={locationFocus ? undefined : { ...coordinate(center), latitudeDelta: initialBounds[3] - initialBounds[1], longitudeDelta: initialBounds[2] - initialBounds[0] }}
      minZoomLevel={minZoom} maxZoomLevel={MAX_ZOOM} rotateEnabled={false} pitchEnabled={false}
      toolbarEnabled={false} moveOnMarkerPress={!priceMode} userInterfaceStyle="light" customMapStyle={theme.styles} showsBuildings={false}
      showsTraffic={ready && showsTraffic}
      onMapReady={() => setReady(true)} onRegionChange={start} onRegionChangeComplete={() => void settle()}>
      {polygonOverlays}
      {routeSegments.map(({ coordinates, color, zIndex }, index) => <Polyline key={index} coordinates={coordinates}
        strokeColor={color} strokeWidth={5} zIndex={zIndex} />)}
      {stationOverlays}
      {rankedRoutes?.stations.map(({ destination }, index) => {
        const rank = routeRanks[index];
        return <Marker key={rank.label} coordinate={coordinate(destination)} anchor={{ x: 0.5, y: 1 }}
          zIndex={10 - index} accessibilityLabel={`${rank.label} cheapest station`}>
          <View style={{ backgroundColor: rank.color, paddingHorizontal: 7, paddingVertical: 3,
            borderWidth: 2, borderColor: 'white', borderRadius: 12 }}>
            <Text allowFontScaling={false} style={{ color: 'white', fontSize: 12, fontWeight: '700' }}>{rank.label}</Text>
          </View>
        </Marker>;
      })}
    </MapView>
    {!!cardStations.length && stationPricing && labelViewport && <StationPriceCards viewport={labelViewport}
      stations={stations} cardStations={cardStations} userPoint={userPoint} pricing={stationPricing} />}
    {!!toMeasure.length && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.measurements]}>
      {toMeasure.map(({ label, key, borderWidth }) => <View key={key + label.id}
        style={[styles.label, styles.contentCard, styles.measureCard, { borderWidth, maxWidth: Math.max(0, size.width - 2 * cityCardInset) },
          label.pending && styles.loadingCard]}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          setMeasurements(old => new Map(old).set(label.id, { key, width, height }));
        }}>
        {renderContents(label, false)}
      </View>)}
    </View>}
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {labels.map((label, priority) => {
        const { position } = label;
        const edge = position.tailAngle !== undefined;
        const scale = edge ? position.scale ?? 1 : 1;
        const { width, height } = position;
        const left = position.x - width / 2, top = position.y - height / 2;
        const highlighted = label.id === selected;
        const pending = label.pending;
        const colors = highlighted ? mapLabelAppearance.selected : mapLabelAppearance.neutral;
        const { leader, pin } = position;
        const surfaceStyle = [styles.label, edge ? styles.edgeLabel : styles.contentCard,
          !edge && pending && styles.loadingCard, { width, height,
            backgroundColor: colors.background, borderColor: colors.border, borderWidth: colors.borderWidth }, pin && styles.cityPin];
        const contents = <>
          {edge && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${position.tailAngle}rad` }] }]}>
            <View style={[styles.edgeTail, {
              left: edgeMarker.diameter - edgeMarker.tailOverlap - colors.borderWidth,
              top: edgeMarker.diameter / 2 - edgeMarker.tailHalfWidth - colors.borderWidth,
              borderLeftColor: colors.border,
            }]} />
          </View>}
          {pending && showShimmer && !pin && <View pointerEvents="none"
            style={[styles.loadingSurface, edge && styles.edgeLabel]}>
            <Animated.View style={[styles.skeletonHighlight, shimmerStyle]} />
          </View>}
          {pin ? <View style={[styles.cityPinDot, { backgroundColor: highlighted ? colors.border : colors.background }]} />
            : renderContents(label, edge)}
        </>;
        return <Fragment key={label.id}>
          {leader && <View pointerEvents="none" style={[styles.cityLeader, {
            width: leader.length, left: (leader.anchor[0] + position.x - leader.length) / 2,
            top: (leader.anchor[1] + position.y) / 2 - 1, backgroundColor: colors.border,
            transform: [{ rotate: `${leader.angle}rad` }],
          }]}><View style={[styles.cityAnchor, { backgroundColor: colors.border }]} /></View>}
          <Pressable accessibilityRole="button" accessibilityLabel={label.accessibilityLabel}
            accessibilityState={{ busy: pending, selected: highlighted }}
            onPress={() => onSelect(label.id)}
            style={[!edge && surfaceStyle, { position: 'absolute', left, top, width, height,
              zIndex: mapLabelLayer(position) * labels.length - priority,
              opacity: position.opacity ?? 1 }]}>
            {edge ? <View pointerEvents="none" style={[surfaceStyle,
              { transform: [{ scale }] }]}>
              {contents}
            </View> : contents}
          </Pressable>
        </Fragment>;
      })}
      {userPosition && <View pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel="Your location"
        style={[styles.userLocationMarker, { left: userPosition[0] - 8, top: userPosition[1] - 8, zIndex: 4 * labels.length + 1 }]}>
        <LocationPulse active={active !== false} showStill />
        <View style={styles.userLocationDot} />
      </View>}
    </View>
    {failure && <View style={styles.warning}><Text style={styles.notice}>The map could not update. Check your connection.</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.notice}>Retry map</Text></Pressable>
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  stationFanPin: { position: 'absolute', ...stationPinSize },
  stationLogoBackground: { position: 'absolute', left: stationPinLabel.x - stationPinLogo.background / 2,
    top: stationPinLabel.y - stationPinLogo.background / 2, width: stationPinLogo.background, height: stationPinLogo.background,
    borderRadius: stationPinLogo.background / 2, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stationBadge: { position: 'absolute', minWidth: stationPinBadge.height, height: stationPinBadge.height, paddingHorizontal: 3,
    borderRadius: stationPinBadge.height / 2, borderWidth: 1, borderColor: '#fff', backgroundColor: '#34383f',
    alignItems: 'center', justifyContent: 'center' },
  stationBadgeSelected: { backgroundColor: '#175DB4' },
  stationLabel: { position: 'absolute', top: stationPinLabel.y - 7, height: 14,
    left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  stationCount: { color: 'white', fontSize: 10, lineHeight: 14, fontWeight: '700', includeFontPadding: false },
  fill: { flex: 1 }, unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  notice: { color: '#E8EDF5', textAlign: 'center' }, warning: { position: 'absolute', top: 10, left: 12, right: 12, padding: 10, backgroundColor: '#243142' },
  label: { padding: mapLabelCard.padding, borderRadius: mapLabelCard.borderRadius, alignItems: 'center',
    justifyContent: 'center' },
  contentCard: { paddingHorizontal: mapLabelCard.contentPaddingX, paddingVertical: mapLabelCard.contentPaddingY },
  measurements: { opacity: 0 },
  measureCard: { position: 'absolute', alignSelf: 'flex-start', height: 'auto' },
  loadingCard: { paddingVertical: mapLabelCard.loadingPaddingY },
  labelName: { textAlign: 'center', fontWeight: mapLabelFontWeight.name },
  labelStatus: { textAlign: 'center' },
  cityPin: { padding: 0, borderWidth: 0, backgroundColor: 'transparent' },
  cityPinDot: { width: cityPinDotSize, height: cityPinDotSize, borderRadius: cityPinDotSize / 2, borderWidth: 2, borderColor: cityPinOutline },
  userLocationMarker: { position: 'absolute', width: 16, height: 16 },
  userLocationDot: { flex: 1, borderRadius: 8, borderWidth: 2, borderColor: '#fff', backgroundColor: '#1a73e8' },
  cityLeader: { position: 'absolute', height: 2 },
  cityAnchor: { position: 'absolute', left: -2, top: -1, width: 4, height: 4, borderRadius: 2 },
  edgeLabel: { borderRadius: edgeMarker.diameter / 2, padding: edgeMarker.padding },
  edgeName: { fontSize: edgeMarker.nameFontSize },
  edgeTail: {
    position: 'absolute', width: 0, height: 0, borderLeftWidth: edgeMarker.tailLength,
    borderTopWidth: edgeMarker.tailHalfWidth, borderBottomWidth: edgeMarker.tailHalfWidth,
    borderTopColor: 'transparent', borderBottomColor: 'transparent',
  },
  loadingSurface: { ...StyleSheet.absoluteFill, borderRadius: mapLabelCard.borderRadius, overflow: 'hidden' },
  skeletonHighlight: { ...StyleSheet.absoluteFill, experimental_backgroundImage: mapLabelShimmer.gradient },
  unavailableText: { color: mapLabelAppearance.unavailableText },
  noReport: { fontStyle: 'italic' },
  retry: { padding: 10, marginTop: 6, borderRadius: 8, backgroundColor: '#354B64' },
  priceColumns: { flexDirection: 'row', justifyContent: 'center', gap: mapLabelPriceGap, alignSelf: 'stretch' },
  priceColumn: { flexShrink: 1, minWidth: 0, alignItems: 'center' },
  priceAmount: { textAlign: 'center' },
  coverage: mapLabelCoverage,
  edgePrices: { flexDirection: 'row', width: 2 * edgeMarker.columnWidth },
  edgeColumn: { width: edgeMarker.columnWidth, alignItems: 'center' },
  edgeDiesel: { marginLeft: 'auto' },
  edgeNozzle: { width: edgeMarker.nozzleSize, height: edgeMarker.nozzleSize },
  cardText: { color: '#FFFFFF', fontWeight: mapLabelFontWeight.regular, includeFontPadding: false },
  price: { fontWeight: mapLabelFontWeight.price, fontVariant: ['tabular-nums'] },
});
