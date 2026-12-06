import { Asset } from 'expo-asset';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fuelNozzles } from '@/fuel/nozzles';
import { useWebAppearance } from '@/hooks/use-web-appearance';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

import { stationOverlayVisibility, stationPinLayout, stationPinOverlaps, stationPinRectangle } from './station-pin';
import { createStationPin, renderStationPin } from './station-marker.web';
import { isSelectedStation, stationOverlayCandidates, stationPinPoint, type StationMarker } from './stations';
import { createStationCards, type StationCardFrame } from './station-cards.web';
import { stationPairFrontId, stationPinTitle } from './station-prices';
import { AREA_FIT_PADDING, cameraBounds, fitZoom, MAP_CAMERA_DURATION_MS, MAX_ZOOM, polygons } from './geometry';
import { LOCATION_PULSE_DURATION_MS } from './location-pulse-timing';
import { areaIdentity, defaultMapCamera, fuelCardEdgeIndicatorsEnabled, mapLevel, showMapStationCards, showMapStations, type MapLevel } from './hierarchy';
import { loadGoogleMaps } from './google-loader.web';
import { guardMapClicks } from './map-drag.web';
import { edgeMarker, type LabelRectangle, type MapLabel, mapLabelCard, mapLabelAppearance, mapLabelCoverage, mapLabelFontWeight, mapLabelFuelColors, mapLabelLayer, mapLabelPriceGap, mapLabelShimmer, mapLabels, placeFuelMapLabels } from './labels';
import { cityCardInset, cityPinDotSize, cityPinOutline, cityPinSize } from './mobile-city-labels';
import { createAreaDots } from './area-dots.web';
import classes from './map-renderer.module.css';
import { fuelMapAreas, fuelMapTheme } from './map-style';
import { mapRouteGeometry, rankedRoutePadding, routePadding, routeRanks } from './driving-route';
import type { Bounds, MapRendererProps, Point, Viewport } from './types';

const literalBounds = (bounds: Bounds) => ({ west: bounds[0], south: bounds[1], east: bounds[2], north: bounds[3] });
const geographicBounds = (bounds: google.maps.LatLngBounds): Bounds => {
  const { west, south, east, north } = bounds.toJSON();
  return [west, south, east, north];
};
function createRankBadge(map: google.maps.Map, [lng, lat]: Point, index: number) {
  const { label, color } = routeRanks[index];
  const badge = document.createElement('span');
  badge.textContent = label;
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = `position:absolute;transform:translate(-50%,-100%);pointer-events:none;color:white;` +
    `background:${color};border:2px solid white;border-radius:12px;padding:3px 7px;font:700 12px system-ui;z-index:${10 - index};`;
  class RankBadgeOverlay extends google.maps.OverlayView {
    onAdd() { this.getPanes()?.floatPane.appendChild(badge); }
    draw() {
      const point = this.getProjection()?.fromLatLngToDivPixel({ lng, lat });
      if (point) {
        badge.style.left = `${point.x}px`;
        badge.style.top = `${point.y}px`;
      }
    }
    onRemove() { badge.remove(); }
  }
  const overlay = new RankBadgeOverlay();
  overlay.setMap(map);
  return overlay;
}
const nozzleUris = {
  gasoline: Asset.fromModule(fuelNozzles.gasoline).uri,
  diesel: Asset.fromModule(fuelNozzles.diesel).uri,
};
type LabelOverlay = google.maps.OverlayView & {
  setLabels(labels: MapLabel[], selected: string | null, level: MapLevel, locationControlWidth: number, userPoint?: Point | null): void;
  scheduleDraw(): void;
};
type AreaPolygon = { shape: google.maps.Polygon; areaId: string; hasOutline: boolean; paths: google.maps.LatLngLiteral[][] };
type LabelCard = {
  label: MapLabel;
  positioner: HTMLDivElement;
  button: HTMLButtonElement;
  name: HTMLSpanElement;
  tail?: HTMLSpanElement;
  regular: HTMLSpanElement;
  compact?: HTMLSpanElement;
  edge: boolean;
  appearance: string;
  priority: number;
  measured?: { mapWidth: number; width: number; height: number };
};
function setEdgeAppearance(card: LabelCard, edge: boolean) {
  if (card.edge === edge) return;
  card.edge = edge;
  const { button, label, name, regular, compact, tail } = card;
  button.style.width = `${edge ? edgeMarker.diameter : label.width}px`;
  button.style.height = `${edge ? edgeMarker.diameter : label.height}px`;
  if (!edge) button.style.transform = 'translate(-50%,-50%)';
  button.style.borderRadius = edge ? '50%' : `${mapLabelCard.borderRadius}px`;
  button.style.padding = edge ? `${edgeMarker.padding}px` : `${mapLabelCard.padding}px`;
  button.style.fontSize = `${edge ? edgeMarker.fontSize : label.fontSize}px`;
  button.style.lineHeight = edge ? `${edgeMarker.lineHeight}px` : `${mapLabelCard.lineHeight}px`;
  name.textContent = edge ? label.edgeName : label.name;
  name.style.fontSize = edge ? `${edgeMarker.nameFontSize}px` : '';
  regular.style.display = edge ? 'none' : 'contents';
  if (compact) compact.style.display = edge ? 'flex' : 'none';
  if (tail) tail.style.display = edge ? 'block' : 'none';
}
function createLabels(map: google.maps.Map, onSelect: (label: MapLabel) => void,
  drawStations: (frame: StationCardFrame, pinRoot: HTMLElement) => boolean,
  onPlaceCards: (frame: StationCardFrame, cityCards: LabelRectangle[]) => void) {
      class Labels extends google.maps.OverlayView {
        private root = document.createElement('div');
        private pinRoot = document.createElement('div');
        private userDot = document.createElement('div');
        private cards = new Map<string, LabelCard>();
        private collisionHiddenCityCards = new Set<string>();
        private frame: number | undefined;
        private selected: string | null = null;
        private level: MapLevel = 'country';
        private locationControlWidth = 0;
        private userPoint?: Point | null;
        onAdd() {
          this.root.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
          this.pinRoot.style.cssText = this.root.style.cssText;
          this.userDot.className = classes.userLocationDot;
          this.userDot.style.setProperty('--location-pulse-duration', `${LOCATION_PULSE_DURATION_MS}ms`);
          this.userDot.hidden = true;
          this.userDot.setAttribute('role', 'img');
          this.userDot.setAttribute('aria-label', 'Your location');
          this.root.appendChild(this.userDot);
          this.getPanes()?.floatPane.appendChild(this.root);
          this.getPanes()?.overlayMouseTarget.appendChild(this.pinRoot);
        }
        setLabels(labels: MapLabel[], selectedId: string | null, level: MapLevel, locationControlWidth: number, userPoint?: Point | null) {
          this.selected = selectedId;
          this.level = level;
          this.locationControlWidth = locationControlWidth;
          this.userPoint = userPoint;
          const nextCards = new Map<string, LabelCard>();
          labels.forEach((label, priority) => {
            const selected = label.id === selectedId;
            const appearance = JSON.stringify([selected, label.center, label.accessibilityLabel, label.name, label.edgeName,
              label.priceRows, label.pending, label.coverage, label.width, label.height, label.fontSize]);
            const previous = this.cards.get(label.id);
            const positioner = previous?.positioner ?? document.createElement('div');
            if (!previous) {
              positioner.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;';
              positioner.style.setProperty('--city-pin-size', `${cityPinSize}px`);
              positioner.style.setProperty('--city-pin-dot-size', `${cityPinDotSize}px`);
              positioner.style.setProperty('--city-pin-outline', cityPinOutline);
              this.root.appendChild(positioner);
            }
            if (previous?.appearance === appearance) {
              nextCards.set(label.id, { ...previous, label, priority });
              return;
            }
            const card = document.createElement('button');
            card.type = 'button';
            google.maps.OverlayView.preventMapHitsFrom(card);
            card.addEventListener('click', () => onSelect(label));
            const hasPrices = label.priceRows.length > 0;
            const pending = label.pending;
            const appearanceStyle = selected ? mapLabelAppearance.selected : mapLabelAppearance.neutral;
            card.setAttribute('aria-label', label.accessibilityLabel);
            if (selected) card.setAttribute('aria-current', 'true');
            card.style.cssText = `appearance:none;box-sizing:border-box;padding:${mapLabelCard.padding}px;overflow:hidden;position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:${label.width}px;height:${label.height}px;color:${selected || hasPrices || pending ? 'white' : mapLabelAppearance.unavailableText};border:${appearanceStyle.borderWidth}px solid ${appearanceStyle.border};border-radius:${mapLabelCard.borderRadius}px;font:${mapLabelFontWeight.regular} ${label.fontSize}px/${mapLabelCard.lineHeight}px system-ui;white-space:pre;text-align:center;pointer-events:auto;cursor:pointer;user-select:none;display:flex;flex-direction:column;align-items:center;justify-content:center;`;
            card.style.backgroundColor = appearanceStyle.background;
            card.style.setProperty('--content-card-padding-x', `${mapLabelCard.contentPaddingX}px`);
            card.style.setProperty('--content-card-padding-y', `${mapLabelCard.contentPaddingY}px`);
            card.style.setProperty('--loading-card-padding-y', `${mapLabelCard.loadingPaddingY}px`);
            card.style.setProperty('--city-pin-background', selected ? appearanceStyle.border : appearanceStyle.background);
            const name = document.createElement('span');
            name.className = classes.labelName;
            name.textContent = label.name;
            name.style.cssText = `max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:${mapLabelFontWeight.name};`;
            card.append(name);
            const regular = document.createElement('span');
            const compact = fuelCardEdgeIndicatorsEnabled ? document.createElement('span') : undefined;
            regular.style.display = 'contents';
            card.append(regular);
            if (compact) {
              compact.style.display = 'none';
              card.append(compact);
            }
            if (pending) {
              card.setAttribute('aria-busy', 'true');
              card.className = classes.loadingMarker;
              card.style.setProperty('--shimmer-gradient', mapLabelShimmer.gradient);
              card.style.setProperty('--shimmer-duration', `${mapLabelShimmer.durationMs}ms`);
            } else {
              const prices = document.createElement('span');
              prices.style.cssText = `display:flex;justify-content:center;align-self:stretch;max-width:100%;gap:${mapLabelPriceGap}px;`;
              if (hasPrices) regular.append(prices);
              if (hasPrices && compact) compact.style.width = `${2 * edgeMarker.columnWidth}px`;
              for (const { fuel, text, edgeText, fuelLabel } of label.priceRows) {
                const priceColumn = document.createElement('span');
                priceColumn.style.cssText = 'display:flex;flex-direction:column;align-items:center;min-width:0;';
                const grade = document.createElement('span');
                grade.textContent = fuelLabel;
                grade.style.color = mapLabelFuelColors[fuel];
                const amount = document.createElement('span');
                amount.textContent = text;
                amount.style.cssText = `min-width:0;text-align:center;white-space:normal;overflow-wrap:anywhere;font-weight:${mapLabelFontWeight.price};font-variant-numeric:tabular-nums;`;
                priceColumn.append(grade, amount);
                prices.append(priceColumn);
                if (!compact) continue;
                const column = document.createElement('span');
                column.style.cssText = `display:flex;flex:none;flex-direction:column;align-items:center;width:${edgeMarker.columnWidth}px;font-weight:${mapLabelFontWeight.price};font-variant-numeric:tabular-nums;`;
                if (fuel === 'diesel') column.style.marginLeft = 'auto';
                const nozzle = document.createElement('img');
                nozzle.src = nozzleUris[fuel];
                nozzle.alt = '';
                nozzle.width = edgeMarker.nozzleSize;
                nozzle.height = edgeMarker.nozzleSize;
                nozzle.style.objectFit = 'contain';
                column.append(nozzle, edgeText);
                compact.append(column);
              }
              if (label.coverage) {
                const status = document.createElement(hasPrices ? 'span' : 'em');
                status.className = classes.labelStatus;
                status.textContent = label.coverage;
                if (hasPrices) {
                  status.style.fontSize = `${mapLabelCoverage.fontSize}px`;
                  status.style.lineHeight = `${mapLabelCoverage.lineHeight}px`;
                  status.style.color = mapLabelCoverage.color;
                }
                regular.append(status);
              }
            }
            let tail: HTMLSpanElement | undefined;
            if (compact) {
              const { diameter, tailLength, tailOverlap, tailHalfWidth } = edgeMarker;
              tail = document.createElement('span');
              tail.style.cssText = `display:none;position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;`;
              const triangle = document.createElement('span');
              triangle.style.cssText = `position:absolute;left:${diameter / 2 - tailOverlap}px;top:${-tailHalfWidth}px;border-top:${tailHalfWidth}px solid transparent;border-bottom:${tailHalfWidth}px solid transparent;border-left:${tailLength}px solid ${appearanceStyle.border};`;
              tail.append(triangle);
              const edgeHitArea = document.createElement('span');
              edgeHitArea.style.cssText = `position:absolute;left:0;top:0;width:${diameter}px;height:${diameter}px;transform:translate(-50%,-50%);cursor:pointer;`;
              edgeHitArea.className = classes.edgeHitArea;
              google.maps.OverlayView.preventMapHitsFrom(edgeHitArea);
              edgeHitArea.addEventListener('click', () => card.click());
              positioner.replaceChildren(edgeHitArea, tail, card);
            } else {
              positioner.replaceChildren(card);
            }
            nextCards.set(label.id, { label, positioner, button: card, name, tail, regular, compact, edge: false, appearance, priority });
          });
          for (const [id, card] of this.cards) {
            if (!nextCards.has(id)) {
              card.positioner.remove();
            }
          }
          this.cards = nextCards;
          this.draw();
        }
        scheduleDraw() {
          this.frame ??= requestAnimationFrame(() => {
            this.frame = undefined;
            this.draw();
          });
        }
        draw() {
          if (this.frame !== undefined) {
            cancelAnimationFrame(this.frame);
            this.frame = undefined;
          }
          const projection = this.getProjection();
          if (!projection) return;
          const center = map.getCenter();
          const paneCenter = center && projection.fromLatLngToDivPixel(center);
          const containerCenter = center && projection.fromLatLngToContainerPixel(center);
          const visible = map.getBounds();
          if (!paneCenter || !containerCenter || !visible) return;
          const host = map.getDiv();
          const viewport = { bounds: geographicBounds(visible), width: host.clientWidth, height: host.clientHeight,
            zoom: map.getZoom() ?? 12 };
          const left = paneCenter.x - containerCenter.x;
          const top = paneCenter.y - containerCenter.y;
          const projectPoint = ([lng, lat]: Point): Point | null => {
            const point = projection.fromLatLngToContainerPixel({ lng, lat });
            return point && [point.x, point.y];
          };
          const cities = this.level === 'city';
          const zoom = map.get('zoomControl') ?? (viewport.width >= 200 && viewport.height >= 200);
          const userPosition = this.userPoint && projectPoint(this.userPoint);
          const frame = { projectPoint, root: this.root, viewport, origin: [left, top] as Point, userPosition };
          const stationCardsVisible = drawStations(frame, this.pinRoot);
          const sizes = new Map<string, { width: number; height: number }>();
          if (!stationCardsVisible) {
            const pending = [...this.cards.values()].filter(card => card.measured?.mapWidth !== viewport.width);
            for (const card of pending) {
              setEdgeAppearance(card, false);
              card.positioner.className = classes.contentCard;
              card.positioner.style.setProperty('--content-card-max-width', `${Math.max(0, viewport.width - 2 * cityCardInset)}px`);
            }
            for (const card of pending) {
              const { width, height } = card.button.getBoundingClientRect();
              card.measured = { mapWidth: viewport.width, width, height };
            }
            for (const { label, measured } of this.cards.values()) {
              if (measured) sizes.set(label.id, measured);
            }
          }
          const positions = stationCardsVisible ? undefined : placeFuelMapLabels({
            labels: [...this.cards.values()].map(({ label }) => label), viewport, projectPoint, level: this.level,
            selected: this.selected, sizes, locationControlWidth: this.locationControlWidth,
            hasZoomControl: zoom, collisionHidden: this.collisionHiddenCityCards,
          });
          const cityCards: LabelRectangle[] = [];
          for (const card of this.cards.values()) {
            const { label, positioner, priority } = card;
            const position = positions?.get(label.id);
            const edge = position?.tailAngle !== undefined;
            positioner.className = edge ? classes.edgePositioner : position?.pin ? classes.cityPin : position ? classes.contentCard : '';
            positioner.classList.toggle(classes.regionCard, this.level === 'region');
            positioner.style.visibility = position ? 'visible' : 'hidden';
            if (position) {
              if (cities && !position.atEdge && !position.pin) cityCards.push(position);
              positioner.style.zIndex = String(mapLabelLayer(position) * this.cards.size - priority);
              positioner.style.transform = `translate(${position.x + left}px, ${position.y + top}px)`;
              positioner.style.opacity = String(position.opacity ?? 1);
              setEdgeAppearance(card, edge);
              if (edge && card.tail) {
                const scale = position.scale ?? 1;
                card.button.style.transform = `translate(-50%,-50%) scale(${scale})`;
                card.tail.style.transform = `rotate(${position.tailAngle}rad) scale(${scale})`;
              }
            }
          }
          this.userDot.hidden = !userPosition || userPosition[0] < 0 || userPosition[0] > viewport.width ||
            userPosition[1] < 0 || userPosition[1] > viewport.height;
          if (!this.userDot.hidden && userPosition) {
            this.userDot.style.left = `${userPosition[0] + left}px`;
            this.userDot.style.top = `${userPosition[1] + top}px`;
            this.userDot.style.zIndex = String(4 * this.cards.size + 1);
          }
          onPlaceCards(frame, cityCards);
        }
        onRemove() {
          if (this.frame !== undefined) cancelAnimationFrame(this.frame);
          this.frame = undefined;
          this.collisionHiddenCityCards.clear();
          this.root.remove();
          this.pinRoot.remove();
        }
      }
  return new Labels();
}
export default function MapRenderer(props: MapRendererProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props);
  const map = useRef<google.maps.Map | null>(null);
  const theme = fuelMapTheme(useWebAppearance());
  const latestTheme = useRef(theme);
  useEffect(() => {
    latestTheme.current = theme;
    map.current?.setOptions({ styles: theme.styles });
  }, [theme]);
  const cameraFrame = useRef<number | null>(null);
  const cancelCameraAnimation = useCallback(() => {
    if (cameraFrame.current !== null) cancelAnimationFrame(cameraFrame.current);
    cameraFrame.current = null;
  }, []);
  const moveCamera = useCallback((instance: google.maps.Map, center: google.maps.LatLngLiteral, zoom: number, animate: boolean) => {
    cancelCameraAnimation();
    const origin = instance.getCenter()?.toJSON();
    const startZoom = instance.getZoom();
    if (origin?.lat === center.lat && origin.lng === center.lng && startZoom === zoom) {
      google.maps.event.trigger(instance, 'idle');
      return;
    }
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !origin || startZoom === undefined) {
      instance.moveCamera({ center, zoom });
      return;
    }
    const start = performance.now();
    const move = (now: number) => {
      const progress = Math.min(1, (now - start) / MAP_CAMERA_DURATION_MS);
      if (progress === 1) {
        cameraFrame.current = null;
        instance.moveCamera({ center, zoom });
        return;
      }
      // Smoothstep eases into and out of the zoom, including the first frame.
      const eased = progress * progress * (3 - 2 * progress);
      cameraFrame.current = requestAnimationFrame(move);
      instance.moveCamera({ center: { lat: origin.lat + (center.lat - origin.lat) * eased,
        lng: origin.lng + (center.lng - origin.lng) * eased }, zoom: startZoom + (zoom - startZoom) * eased });
    };
    cameraFrame.current = requestAnimationFrame(move);
    latest.current.onMove();
  }, [cancelCameraAnimation]);
  const focusedBounds = useRef<Bounds | null>(null);
  const focusedZoom = useRef<MapRendererProps['zoomFocus']>(null);
  const focusedLocation = useRef<MapRendererProps['locationFocus']>(null);
  const shapes = useRef<AreaPolygon[]>([]);
  const overlay = useRef<LabelOverlay | null>(null);
  const refreshStations = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY;
  const version = props.snapshot.index!.version;
  const { route, rankedRoutes, active, showsTraffic } = props;
  useEffect(() => { if (active === false) cancelCameraAnimation(); }, [active, cancelCameraAnimation]);
  const index = props.snapshot.index!;
  const level = props.snapshot.viewport ? mapLevel(index, props.snapshot.viewport, props.snapshot.drillDown) : 'country';
  const areaIds = useMemo(() => new Map(index.cities.map(city => [city.id, areaIdentity(city, level)[0]])), [index, level]);
  useEffect(() => { latest.current = props; }, [props]);
  useEffect(() => {
    if (!key || !host.current) return;
    const element = host.current;
    const clicks = guardMapClicks(element);
    const interruptCamera = () => {
      const wasMoving = cameraFrame.current !== null;
      cancelCameraAnimation();
      latest.current.onCameraGesture?.();
      if (wasMoving && map.current) google.maps.event.trigger(map.current, 'idle');
    };
    element.addEventListener('wheel', interruptCamera, { passive: true });
    element.addEventListener('pointerdown', interruptCamera, true);
    let active = true;
    let resize: ResizeObserver | undefined;
    const listeners: google.maps.MapsEventListener[] = [];
    const callbacks = window as unknown as { gm_authFailure?: () => void };
    const previousAuthFailure = callbacks.gm_authFailure;
    const authFailure = () => { if (active) setError(true); previousAuthFailure?.(); };
    callbacks.gm_authFailure = authFailure;
    setError(false); setReady(false);
    void loadGoogleMaps(key).then(() => {
      if (!active || !host.current) return;
      const index = latest.current.snapshot.index!;
      const bounds = cameraBounds(index.bbox);
      let cameraInitialized = !!(host.current.clientWidth && host.current.clientHeight);
      const { center: [lng, lat], zoom } = defaultMapCamera(index, {
        width: host.current.clientWidth, height: host.current.clientHeight,
      }, latest.current.metroBounds, latest.current.locationFocus);

      const instance = new google.maps.Map(host.current, {
        center: { lat, lng }, zoom, maxZoom: MAX_ZOOM, isFractionalZoomEnabled: true,
        restriction: { latLngBounds: literalBounds(bounds), strictBounds: false },
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
        rotateControl: false, tilt: 0, heading: 0, gestureHandling: 'greedy',
        backgroundColor: latestTheme.current.background, styles: latestTheme.current.styles,
      });
      map.current = instance; focusedBounds.current = null; focusedLocation.current = null; focusedZoom.current = null;
      const markers = new Map<string, { button: HTMLButtonElement; station: StationMarker; highlighted: boolean; frontId?: string }>();
      const drawStationCards = createStationCards();
      const labels = createLabels(instance, label => latest.current.onSelect(label.id), (frame, pinRoot) => {
        const { stationPricing, snapshot } = latest.current;
        const stations = updateStations(frame.viewport, pinRoot);
        const stationCards = snapshot.viewport && showMapStationCards(index, snapshot.viewport, snapshot.drillDown);
        return drawStationCards(frame, stations, stationCards ? stationPricing : undefined);
      }, (frame, cards) => {
        for (const { button, station, highlighted } of markers.values()) {
          const point = frame.projectPoint(stationPinPoint(station));
          const layout = stationPinLayout(station);
          const visibility = point ? stationOverlayVisibility(stationPinRectangle(point, layout), frame.viewport) : 'outside';
          button.hidden = !point || visibility === 'outside' ||
            (visibility === 'inside' && !highlighted && stationPinOverlaps(point, layout, cards));
          if (point && !button.hidden) {
            const { anchor } = layout;
            button.style.transform = `translate(${frame.origin[0] + point[0] - anchor.x}px, ${frame.origin[1] + point[1] - anchor.y}px)`;
          }
        }
      });
      const readViewport = (): Viewport | undefined => {
        const visible = instance.getBounds();
        if (!visible || !host.current?.clientWidth || !host.current.clientHeight || !active) return;
        return { bounds: geographicBounds(visible), zoom: instance.getZoom() ?? 12,
          width: host.current.clientWidth, height: host.current.clientHeight };
      };
      const updateStations = (viewport: Viewport, pinRoot: HTMLElement) => {
        const { active, areaZooming, stationPricing, stationExpansion, snapshot } = latest.current;
        const stationLevelView = areaZooming ? snapshot.viewport ?? viewport : viewport;
        const wanted = cameraFrame.current !== null ? [...markers.values()].map(({ station }) => station)
          : active !== false && showMapStations(index, stationLevelView, snapshot.drillDown)
          ? stationOverlayCandidates(viewport, stationExpansion)
          : [];
        const remaining = new Set(markers.keys());
        for (const station of wanted) {
          remaining.delete(station.id);
          let entry = markers.get(station.id);
          const highlighted = isSelectedStation(station, stationPricing?.selection);
          const title = stationPinTitle(station);
          const frontId = stationPairFrontId(station, stationPricing);
          if (!entry) {
            const button = createStationPin(station, highlighted, frontId);
            const marker = { button, station, highlighted, frontId };
            button.addEventListener('click', () => {
              const view = readViewport();
              if (view) latest.current.onStationPinPress(marker.station, view);
            });
            pinRoot.appendChild(button);
            markers.set(station.id, marker);
            entry = marker;
          } else if (entry.station !== station || entry.highlighted !== highlighted || entry.frontId !== frontId) {
            renderStationPin(entry.button, station, highlighted, frontId);
            entry.station = station;
            entry.highlighted = highlighted;
            entry.frontId = frontId;
          }
          if (entry.button.title !== title) {
            entry.button.title = title;
            entry.button.setAttribute('aria-label', title);
          }
        }
        for (const id of remaining) {
          markers.get(id)?.button.remove();
          markers.delete(id);
        }
        return wanted;
      };
      labels.setMap(instance); overlay.current = labels;
      const scheduleStationDraw = () => labels.scheduleDraw();
      refreshStations.current = scheduleStationDraw;
      listeners.push(instance.addListener('bounds_changed', () => {
        labels.scheduleDraw();
        if (cameraFrame.current === null) latest.current.onMove(readViewport());
      }));
      listeners.push(instance.addListener('idle', () => {
        if (cameraFrame.current !== null) return;
        const viewport = readViewport();
        if (viewport) {
          labels.scheduleDraw();
          latest.current.onIdle(viewport, focusedZoom.current);
        }
      }));
      listeners.push(instance.addListener('dragstart', () => {
        clicks.dragStarted();
        interruptCamera();
      }));
      const updateSize = () => {
        const width = host.current?.clientWidth, height = host.current?.clientHeight;
        if (!width || !height) return;
        instance.setOptions({ minZoom: fitZoom(bounds, width, height, 0) });
        if (!cameraInitialized) {
          const { center: [lng, lat], zoom } = defaultMapCamera(index, { width, height }, latest.current.metroBounds, latest.current.locationFocus);
          instance.setCenter({ lat, lng });
          instance.setZoom(zoom);
          cameraInitialized = true;
        }
        labels.scheduleDraw();
        setReady(true);
      };
      resize = new ResizeObserver(updateSize); resize.observe(host.current); updateSize();
    }).catch(() => { if (active) setError(true); });
    return () => {
      clicks.dispose();
      element.removeEventListener('wheel', interruptCamera);
      element.removeEventListener('pointerdown', interruptCamera, true);
      cancelCameraAnimation();
      active = false; resize?.disconnect(); listeners.forEach(listener => listener.remove());
      refreshStations.current = null;
      overlay.current?.setMap(null); overlay.current = null;
      map.current = null;
      if (callbacks.gm_authFailure === authFailure) callbacks.gm_authFailure = previousAuthFailure;
    };
  }, [key, version, retry, cancelCameraAnimation, moveCamera]);
  useEffect(() => {
    if (!props.focusBounds) { focusedBounds.current = null; return; }
    if (!ready || !map.current || props.active === false || !host.current?.clientWidth || focusedBounds.current === props.focusBounds) return;
    cancelCameraAnimation();
    map.current.fitBounds(literalBounds(props.focusBounds), AREA_FIT_PADDING);
    focusedBounds.current = props.focusBounds;
  }, [ready, props.focusBounds, props.active, cancelCameraAnimation]);
  useEffect(() => {
    const point = props.locationFocus;
    const instance = map.current;
    const width = host.current?.clientWidth;
    const height = host.current?.clientHeight;
    if (!ready || !instance || props.active === false || !point || !width || !height || focusedLocation.current === point) return;
    cancelCameraAnimation();
    focusedLocation.current = point;

    if (!point.animate && point.areaBounds && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      instance.fitBounds(literalBounds(point.areaBounds), AREA_FIT_PADDING);
      return;
    }
    const [lng, lat] = point.center;
    const zoom = point.areaBounds ? fitZoom(point.areaBounds, width, height, AREA_FIT_PADDING) : point.zoom;
    moveCamera(instance, { lat, lng }, zoom, !!point.animate);
  }, [ready, props.locationFocus, props.active, cancelCameraAnimation, moveCamera]);
  useEffect(() => {
    const focus = props.zoomFocus;
    if (!ready || !map.current || props.active === false || !focus || !host.current?.clientWidth || focusedZoom.current === focus) return;
    cancelCameraAnimation();
    const center = focus.center ? { lng: focus.center[0], lat: focus.center[1] } : map.current.getCenter()?.toJSON();
    focusedZoom.current = focus;
    if (center) moveCamera(map.current, center, focus.zoom, !!focus.animate);
    else map.current.setZoom(focus.zoom);
  }, [ready, props.zoomFocus, props.active, cancelCameraAnimation, moveCamera]);
  useEffect(() => {
    if (!ready || error || !map.current || !showsTraffic) return;
    const traffic = new google.maps.TrafficLayer({ map: map.current });
    return () => traffic.setMap(null);
  }, [ready, error, showsTraffic]);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || (!route && !rankedRoutes) || active === false) return;
    cancelCameraAnimation();
    const { points, segments } = mapRouteGeometry(route, rankedRoutes);
    const bounds = new google.maps.LatLngBounds();
    points.forEach(([lng, lat]) => bounds.extend({ lng, lat }));
    const lines = segments.map(({ points, color, zIndex }) => new google.maps.Polyline({
      map: instance, path: points.map(([lng, lat]) => ({ lat, lng })),
      strokeColor: color, strokeWeight: 5, zIndex, clickable: false,
    }));
    const badges = rankedRoutes?.stations.map(({ destination }, index) => createRankBadge(instance, destination, index));
    if (points.length) instance.fitBounds(bounds, rankedRoutes ? rankedRoutePadding : routePadding);
    return () => {
      lines.forEach(line => line.setMap(null));
      badges?.forEach(badge => badge.setMap(null));
    };
  }, [ready, route, rankedRoutes, active, cancelCameraAnimation]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const features = props.selectionOutline ? [...props.snapshot.features, props.selectionOutline] : props.snapshot.features;
    shapes.current = features.map(feature => {
      const outlineOnly = feature === props.selectionOutline;
      const areaId = outlineOnly ? feature.id : areaIds.get(feature.id) ?? feature.id;
      // A Maps polygon accepts disjoint outer rings and oppositely wound holes.
      const paths = polygons(feature.geometry).flatMap(rings => rings.map(ring => ring.map(([lng, lat]) => ({ lat, lng }))));
      const shape = new google.maps.Polygon({
        map: map.current, clickable: !outlineOnly, paths,
      });
      shape.addListener('click', () => latest.current.onAreaPress(areaId));
      return { shape, areaId, hasOutline: feature.id === areaId, paths };
    });
    return () => {
      for (const { shape } of shapes.current) {
        google.maps.event.clearInstanceListeners(shape);
        shape.setMap(null);
      }
      shapes.current = [];
    };
  }, [ready, props.snapshot.features, props.selectionOutline, areaIds]);
  useEffect(() => {
    for (const { shape, areaId, hasOutline } of shapes.current) {
      const selected = areaId === props.selected;
      const showBoundary = !props.hideAreaBoundaries && (areaId !== 'country:PH' || selected);
      const area = selected ? (props.areaZooming ? fuelMapAreas.drilling :
        props.outlineOnlySelection ? fuelMapAreas.outline : fuelMapAreas.selected) : fuelMapAreas.neutral;
      shape.setOptions({
        strokeColor: area.stroke, strokeWeight: showBoundary && hasOutline ? area.strokeWidth : 0,
        fillColor: area.fill, fillOpacity: showBoundary ? area.opacity : 0,
        zIndex: selected ? 1 : 0,
      });
    }
  }, [ready, props.snapshot.features, props.selectionOutline, areaIds, props.selected, props.hideAreaBoundaries,
    props.areaZooming, props.outlineOnlySelection]);
  useEffect(() => {
    if (level !== 'province' && level !== 'city') return;
    if (!ready || !map.current || !props.selected || props.hideAreaBoundaries) return;
    const paths = shapes.current.flatMap(area => area.areaId === props.selected ? area.paths : []);
    if (!paths.length) return;
    const dots = createAreaDots(map.current, paths, !!props.areaZooming);
    return () => dots?.setMap(null);
  }, [level, ready, props.snapshot.features, props.selectionOutline, areaIds, props.selected, props.hideAreaBoundaries, props.areaZooming]);
  useEffect(() => {
    if (ready) refreshStations.current?.();
  }, [ready, props.active, props.areaZooming, props.snapshot.drillDown, props.stationPricing, props.stationExpansion]);
  useEffect(() => {
    if (!overlay.current || !ready) return;
    overlay.current.setLabels(mapLabels(props.snapshot, props.selected),
      props.selected, level, props.locationControlWidth, props.userPoint);
  }, [ready, props.snapshot, props.selected, level, props.locationControlWidth, props.userPoint]);
  return <View style={styles.fill}>
    <div ref={host} data-pull-refresh-ignore aria-label="Philippine fuel price map by geographic level"
      style={{ height: '100%', width: '100%', position: 'relative', zIndex: 0, backgroundColor: theme.background, visibility: error ? 'hidden' : 'visible' }} />
    {(!key || error || !ready) && <View style={styles.message}>
      <Text style={styles.text}>{!key ? 'The map is not available in this build.' : error ? 'The map could not load. Check your connection and retry.' : 'Loading map…'}</Text>
      {key && error && <Pressable accessibilityRole="button" onPress={() => setRetry(value => value + 1)} style={styles.retry}><Text style={styles.text}>Retry map</Text></Pressable>}
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  message: { position: 'absolute', maxWidth: '90%', padding: 14, gap: 8,
    backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 12 },
  text: { color: '#EDF2F8', textAlign: 'center' },
  retry: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12,
    backgroundColor: colors.raised, borderRadius: 8 },
});
