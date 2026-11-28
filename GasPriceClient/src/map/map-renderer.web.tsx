import { Asset } from 'expo-asset';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fuelNozzles } from '@/fuel/nozzles';

import { stationPin, stationPinImage, stationPinLabel, stationPinOverlaps } from './station-pin';
import { stationBoundary, stationClusterZoom, stationDirections, stationMarkers } from './stations';
import { boundsCenter, cameraBounds, fitZoom, FUEL_CARD_PAN_DURATION_MS, MAX_ZOOM, polygons } from './geometry';
import { areaIdentity, defaultMapCamera, mapLevel, type MapLevel } from './hierarchy';
import { loadGoogleMaps } from './google-loader.web';
import { edgeMarker, labelPosition, type LabelRectangle, type MapLabel, mapLabelColors, mapLabelNozzle, mapLabelShimmer, mapLabels, placeDesktopCityLabels, placeDesktopProvinceLabels } from './labels';
import { cityCardInset, cityLabelControls, cityPinDotSize, cityPinSize, placeMobileCityLabels } from './mobile-city-labels';
import classes from './map-renderer.module.css';
import type { Bounds, MapRendererProps, Point, Viewport } from './types';

const literalBounds = (bounds: Bounds) => ({ west: bounds[0], south: bounds[1], east: bounds[2], north: bounds[3] });
const geographicBounds = (bounds: google.maps.LatLngBounds): Bounds => {
  const { west, south, east, north } = bounds.toJSON();
  return [west, south, east, north];
};
const nozzleUris = {
  gasoline: Asset.fromModule(fuelNozzles.gasoline).uri,
  diesel: Asset.fromModule(fuelNozzles.diesel).uri,
};
type LabelOverlay = google.maps.OverlayView & {
  setLabels(labels: MapLabel[], selected: string | null, level: MapLevel, hasLocationControl: boolean): void;
  scheduleDraw(): void;
};
type AreaPolygon = { shape: google.maps.Polygon; areaId: string; hasOutline: boolean };
type LabelCard = {
  label: MapLabel;
  positioner: HTMLDivElement;
  button: HTMLButtonElement;
  name: HTMLSpanElement;
  tail: HTMLSpanElement;
  leader: HTMLSpanElement;
  regular: HTMLSpanElement;
  compact: HTMLSpanElement;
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
  button.style.borderRadius = edge ? '50%' : '7px';
  button.style.padding = edge ? `${edgeMarker.padding}px` : '4px';
  button.style.fontSize = `${edge ? edgeMarker.fontSize : label.fontSize}px`;
  button.style.lineHeight = edge ? `${edgeMarker.lineHeight}px` : '16px';
  name.textContent = edge ? label.edgeName : label.name;
  name.style.fontSize = edge ? `${edgeMarker.nameFontSize}px` : '';
  regular.style.display = edge ? 'none' : 'contents';
  compact.style.display = edge ? 'flex' : 'none';
  tail.style.display = edge ? 'block' : 'none';
}
function createLabels(map: google.maps.Map, onSelect: (label: MapLabel) => void,
  onPlaceCards: (cards: LabelRectangle[], projectPoint: (point: Point) => Point | null) => void) {
      class Labels extends google.maps.OverlayView {
        private root = document.createElement('div');
        private cards = new Map<string, LabelCard>();
        private collisionHiddenCityCards = new Set<string>();
        private frame: number | undefined;
        private selected: string | null = null;
        private level: MapLevel = 'country';
        private hasLocationControl = false;
        onAdd() { this.root.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;'; this.getPanes()?.floatPane.appendChild(this.root); }
        setLabels(labels: MapLabel[], selectedId: string | null, level: MapLevel, hasLocationControl: boolean) {
          this.selected = selectedId;
          this.level = level;
          this.hasLocationControl = hasLocationControl;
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
            const colors = selected ? mapLabelColors.selected : pending ? mapLabelColors.skeleton : mapLabelColors.neutral;
            card.setAttribute('aria-label', label.accessibilityLabel);
            if (selected) card.setAttribute('aria-current', 'true');
            card.style.cssText = `appearance:none;box-sizing:border-box;padding:4px;overflow:hidden;position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:${label.width}px;height:${label.height}px;color:${selected || hasPrices || pending ? 'white' : mapLabelColors.unavailableText};border:2px solid ${colors.border};border-radius:7px;font:600 ${label.fontSize}px/16px system-ui;white-space:pre;text-align:center;pointer-events:auto;cursor:pointer;user-select:none;font-variant-numeric:tabular-nums;display:flex;flex-direction:column;align-items:center;justify-content:center;`;
            card.style.backgroundColor = colors.background;
            card.style.setProperty('--city-pin-color', colors.border);
            card.style.setProperty('--city-pin-background', colors.background);
            const name = document.createElement('span');
            name.className = classes.cityName;
            name.textContent = label.name;
            name.style.cssText = 'max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            card.append(name);
            const regular = document.createElement('span');
            const compact = document.createElement('span');
            regular.style.display = 'contents';
            compact.style.display = 'none';
            card.append(regular, compact);
            if (pending) {
              card.setAttribute('aria-busy', 'true');
              card.className = classes.loadingMarker;
              card.style.setProperty('--shimmer-gradient', mapLabelShimmer.gradient);
              card.style.setProperty('--shimmer-duration', `${mapLabelShimmer.durationMs}ms`);
            } else {
              if (hasPrices) compact.style.width = `${2 * edgeMarker.columnWidth}px`;
              for (const { fuel, text, edgeText } of label.priceRows) {
                const row = document.createElement('span');
                row.style.cssText = `display:flex;align-items:center;gap:${mapLabelNozzle.gap}px;`;
                const nozzle = document.createElement('img');
                nozzle.src = nozzleUris[fuel];
                nozzle.alt = '';
                nozzle.width = mapLabelNozzle.size;
                nozzle.height = mapLabelNozzle.size;
                nozzle.style.objectFit = 'contain';
                row.append(nozzle, text);
                regular.append(row);
                const column = document.createElement('span');
                column.style.cssText = `display:flex;flex:none;flex-direction:column;align-items:center;width:${edgeMarker.columnWidth}px;`;
                if (fuel === 'diesel') column.style.marginLeft = 'auto';
                const compactNozzle = nozzle.cloneNode() as HTMLImageElement;
                compactNozzle.width = edgeMarker.nozzleSize;
                compactNozzle.height = edgeMarker.nozzleSize;
                column.append(compactNozzle, edgeText);
                compact.append(column);
              }
              if (label.coverage) {
                const status = document.createElement(hasPrices ? 'span' : 'em');
                status.className = classes.cityStatus;
                status.textContent = label.coverage;
                regular.append(status);
              }
            }
            const { diameter, tailLength, tailOverlap, tailHalfWidth } = edgeMarker;
            const tail = document.createElement('span');
            tail.style.cssText = `display:none;position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;`;
            const triangle = document.createElement('span');
            triangle.style.cssText = `position:absolute;left:${diameter / 2 - tailOverlap}px;top:${-tailHalfWidth}px;border-top:${tailHalfWidth}px solid transparent;border-bottom:${tailHalfWidth}px solid transparent;border-left:${tailLength}px solid ${colors.border};`;
            tail.append(triangle);
            const leader = document.createElement('span');
            leader.className = classes.cityLeader;
            leader.style.color = colors.border;
            const edgeHitArea = document.createElement('span');
            edgeHitArea.style.cssText = `position:absolute;left:0;top:0;width:${diameter}px;height:${diameter}px;transform:translate(-50%,-50%);cursor:pointer;`;
            edgeHitArea.className = classes.edgeHitArea;
            google.maps.OverlayView.preventMapHitsFrom(edgeHitArea);
            edgeHitArea.addEventListener('click', () => card.click());
            positioner.replaceChildren(edgeHitArea, tail, leader, card);
            nextCards.set(label.id, { label, positioner, button: card, name, tail, leader, regular, compact, edge: false, appearance, priority });
          });
          for (const [id, card] of this.cards) {
            if (!nextCards.has(id)) {
              this.collisionHiddenCityCards.delete(id);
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
          const viewport = { bounds: geographicBounds(visible), width: host.clientWidth, height: host.clientHeight };
          const left = paneCenter.x - containerCenter.x;
          const top = paneCenter.y - containerCenter.y;
          const projectPoint = ([lng, lat]: Point): Point | null => {
            const point = projection.fromLatLngToContainerPixel({ lng, lat });
            return point && [point.x, point.y];
          };
          const narrow = window.innerWidth < 900;
          const cities = this.level === 'city';
          const mobile = cities && narrow;
          const desktopProvinces = this.level === 'province' && !narrow;
          const zoom = map.get('zoomControl') ?? (viewport.width >= 200 && viewport.height >= 200);
          const controls = cities || desktopProvinces ? cityLabelControls(viewport, this.hasLocationControl, zoom) : [];
          const sizes = new Map<string, { width: number; height: number }>();
          if (cities) {
            const pending = [...this.cards.values()].filter(card => card.measured?.mapWidth !== viewport.width);
            for (const card of pending) {
              setEdgeAppearance(card, false);
              card.positioner.className = classes.cityCard;
              card.positioner.style.setProperty('--city-card-max-width', `${viewport.width - 2 * cityCardInset}px`);
            }
            for (const card of pending) {
              const { width, height } = card.button.getBoundingClientRect();
              card.measured = { mapWidth: viewport.width, width, height };
            }
          }
          if (mobile) {
            for (const { label, measured } of this.cards.values()) {
              if (measured) sizes.set(label.id, measured);
            }
          }
          const mobilePositions = mobile ? placeMobileCityLabels([...this.cards.values()].map(card => card.label),
            viewport, projectPoint, this.selected, sizes, controls) : undefined;
          let desktopPositions;
          if (cities && !mobile) {
            const labels = [...this.cards.values()].map(({ label, measured }) =>
              measured ? { ...label, width: measured.width, height: measured.height } : label);
            desktopPositions = placeDesktopCityLabels(labels, viewport, projectPoint, controls,
              this.collisionHiddenCityCards, this.selected);
          } else {
            this.collisionHiddenCityCards.clear();
            if (desktopProvinces) {
              desktopPositions = placeDesktopProvinceLabels([...this.cards.values()].map(card => card.label),
                viewport, projectPoint, controls);
            }
          }
          const placed: LabelRectangle[] = [];
          const cityCards: LabelRectangle[] = [];
          for (const card of this.cards.values()) {
            const { label, positioner, priority, leader } = card;
            if (mobilePositions) {
              const position = mobilePositions.get(label.id);
              positioner.style.visibility = position ? 'visible' : 'hidden';
              positioner.style.opacity = '1';
              if (!position) continue;
              if (!position.pin) cityCards.push(position);
              setEdgeAppearance(card, false);
              positioner.className = position.pin ? classes.cityPin : classes.cityCard;
              positioner.style.zIndex = String((position.pin ? 1 : 2) * this.cards.size - priority);
              positioner.style.transform = `translate(${position.x + left}px, ${position.y + top}px)`;
              const line = position.leader;
              leader.style.display = line ? 'block' : 'none';
              if (line) {
                const [x, y] = line.anchor;
                leader.style.width = `${line.length}px`;
                leader.style.transform = `translate(${x - position.x}px, ${y - position.y}px) rotate(${line.angle}rad)`;
              }
              continue;
            }
            leader.style.display = 'none';
            const position = desktopPositions ? desktopPositions.get(label.id) : labelPosition(label, viewport, projectPoint, placed);
            const edge = position?.tailAngle !== undefined;
            positioner.className = edge ? classes.edgePositioner : position?.pin ? classes.cityPin : cities && position ? classes.cityCard : '';
            positioner.style.visibility = position ? 'visible' : 'hidden';
            if (position) {
              if (!desktopPositions && !position.atEdge) placed.push(position);
              if (cities && !position.atEdge && !position.pin) cityCards.push(position);
              positioner.style.zIndex = String((position.pin ? 1 : edge ? 2 : position.atEdge ? 3 : 4) * this.cards.size - priority);
              positioner.style.transform = `translate(${position.x + left}px, ${position.y + top}px)`;
              positioner.style.opacity = String(position.opacity ?? 1);
              setEdgeAppearance(card, edge);
              if (edge) {
                const scale = position.scale ?? 1;
                card.button.style.transform = `translate(-50%,-50%) scale(${scale})`;
                card.tail.style.transform = `rotate(${position.tailAngle}rad) scale(${scale})`;
              }
            }
          }
          onPlaceCards(cityCards, projectPoint);
        }
        onRemove() {
          if (this.frame !== undefined) cancelAnimationFrame(this.frame);
          this.frame = undefined;
          this.collisionHiddenCityCards.clear();
          this.root.remove();
        }
      }
  return new Labels();
}
export default function MapRenderer(props: MapRendererProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props);
  const map = useRef<google.maps.Map | null>(null);
  const cardPanFrame = useRef<number | null>(null);
  const cancelCardPan = useCallback(() => {
    if (cardPanFrame.current !== null) cancelAnimationFrame(cardPanFrame.current);
    cardPanFrame.current = null;
  }, []);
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
  const index = props.snapshot.index!;
  const level = props.snapshot.viewport ? mapLevel(index, props.snapshot.viewport) : 'country';
  const areaIds = useMemo(() => new Map(index.cities.map(city => [city.id, areaIdentity(city, level)[0]])), [index, level]);
  const boundary = stationBoundary(props.snapshot.features, props.selected);
  useEffect(() => { latest.current = props; }, [props]);
  useEffect(() => {
    if (!key || !host.current) return;
    let active = true;
    let resize: ResizeObserver | undefined;
    let redrawOnResize: (() => void) | undefined;
    let disposeStations: (() => void) | undefined;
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
      }, latest.current.metroBounds);

      const instance = new google.maps.Map(host.current, {
        center: { lat, lng }, zoom, maxZoom: MAX_ZOOM, isFractionalZoomEnabled: true,
        restriction: { latLngBounds: literalBounds(bounds), strictBounds: false },
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
        rotateControl: false, tilt: 0, heading: 0, gestureHandling: 'greedy',
        styles: [{ featureType: 'poi', stylers: [{ visibility: 'off' }] }, { featureType: 'transit', stylers: [{ visibility: 'off' }] }],
      });
      map.current = instance; focusedBounds.current = null; focusedLocation.current = null; focusedZoom.current = null;
      const markers = new Map<string, { marker: google.maps.Marker; station: ReturnType<typeof stationMarkers>[number] }>();
      const labels = createLabels(instance, label => {
        cancelCardPan();
        const [lng, lat] = label.center;
        const origin = instance.getCenter()?.toJSON();
        if (!origin) {
          instance.setCenter({ lng, lat });
        } else if (origin.lng !== lng || origin.lat !== lat) {
          const start = performance.now();
          const pan = (now: number) => {
            const progress = Math.min(1, (now - start) / FUEL_CARD_PAN_DURATION_MS);
            if (progress === 1) {
              cardPanFrame.current = null;
              instance.setCenter({ lng, lat });
              return;
            }
            const eased = 1 - (1 - progress) ** 3;
            instance.setCenter({ lng: origin.lng + (lng - origin.lng) * eased, lat: origin.lat + (lat - origin.lat) * eased });
            cardPanFrame.current = requestAnimationFrame(pan);
          };
          cardPanFrame.current = requestAnimationFrame(pan);
        }
        latest.current.onSelect(label.id);
      }, (cards, projectPoint) => {
        for (const { marker, station } of markers.values()) {
          const point = projectPoint([station.lng, station.lat]);
          const visible = !point || !stationPinOverlaps(point, cards);
          if (marker.getVisible() !== visible) marker.setVisible(visible);
        }
      });
      labels.setMap(instance); overlay.current = labels;
      const readViewport = (): Viewport | undefined => {
        const visible = instance.getBounds();
        if (!visible || !host.current?.clientWidth || !host.current.clientHeight || !active) return;
        return { bounds: geographicBounds(visible), zoom: instance.getZoom() ?? 12,
          width: host.current.clientWidth, height: host.current.clientHeight };
      };
      const info = new google.maps.InfoWindow({ disableAutoPan: true });
      let openStationId: string | undefined;
      // Let Maps move the existing markers with the camera. Reconcile once the viewport settles.
      const updateStations = (viewport?: Viewport) => {
        const { snapshot, selected, active } = latest.current;
        const wanted = active !== false && viewport && mapLevel(index, viewport) === 'city'
          ? stationMarkers(viewport, stationBoundary(snapshot.features, selected), index.cities.find(city => city.id === selected)?.bbox)
          : [];
        const remaining = new Set(markers.keys());
        for (const station of wanted) {
          remaining.delete(station.id);
          const existing = markers.get(station.id);
          if (existing && existing.station.count === station.count && existing.station.lat === station.lat &&
              existing.station.lng === station.lng && existing.station.name === station.name) continue;
          const { width, height, anchor } = stationPin;
          const options: google.maps.MarkerOptions = {
            position: { lat: station.lat, lng: station.lng },
            title: station.count > 1 ? station.count + ' fuel stations' : station.name,
            icon: {
              url: Asset.fromModule(stationPinImage(station.count)).uri,
              scaledSize: new google.maps.Size(width, height),
              anchor: new google.maps.Point(anchor.x, anchor.y),
              labelOrigin: new google.maps.Point(stationPinLabel.x, stationPinLabel.y),
            },
            label: station.count > 1
              ? { text: String(station.count), color: '#fff', fontSize: '10px', fontWeight: '700' }
              : null,
          };
          if (existing) {
            existing.station = station;
            existing.marker.setOptions(options);
            continue;
          }
          const marker = new google.maps.Marker({ ...options, map: instance });
          const entry = { marker, station };
          markers.set(station.id, entry);
          marker.addListener('click', () => {
            const current = entry.station;
            if (current.count > 1) {
              info.close();
              instance.setCenter({ lat: current.lat, lng: current.lng });
              instance.setZoom(stationClusterZoom(instance.getZoom() ?? 10));
              return;
            }
            const link = document.createElement('a');
            link.href = stationDirections(current);
            link.textContent = current.name + ' · Get directions';
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            info.setContent(link);
            info.open({ map: instance, anchor: marker, shouldFocus: false });
            openStationId = current.id;
          });
        }
        for (const id of remaining) {
          if (openStationId === id) {
            info.close();
            openStationId = undefined;
          }
          const { marker } = markers.get(id)!;
          google.maps.event.clearInstanceListeners(marker);
          marker.setMap(null);
          markers.delete(id);
        }
      };
      refreshStations.current = () => {
        updateStations(readViewport());
        labels.scheduleDraw();
      };
      disposeStations = () => {
        info.close();
        for (const { marker } of markers.values()) {
          google.maps.event.clearInstanceListeners(marker);
          marker.setMap(null);
        }
        markers.clear();
      };
      listeners.push(instance.addListener('bounds_changed', () => {
        labels.scheduleDraw();
        latest.current.onMove(readViewport());
      }));
      listeners.push(instance.addListener('idle', () => {
        if (cardPanFrame.current !== null) return;
        const viewport = readViewport();
        if (viewport) {
          updateStations(viewport);
          labels.scheduleDraw();
          latest.current.onIdle(viewport);
        }
      }));
      listeners.push(instance.addListener('dragstart', cancelCardPan));
      listeners.push(instance.addListener('zoom_changed', cancelCardPan));
      const updateSize = () => {
        const width = host.current?.clientWidth, height = host.current?.clientHeight;
        if (!width || !height) return;
        instance.setOptions({ minZoom: fitZoom(bounds, width, height, 0) });
        if (!cameraInitialized) {
          const { center: [lng, lat], zoom } = defaultMapCamera(index, { width, height }, latest.current.metroBounds);
          instance.setCenter({ lat, lng });
          instance.setZoom(zoom);
          cameraInitialized = true;
        }
        labels.scheduleDraw();
        setReady(true);
      };
      resize = new ResizeObserver(updateSize); resize.observe(host.current); updateSize();
      redrawOnResize = () => labels.scheduleDraw();
      window.addEventListener('resize', redrawOnResize);
    }).catch(() => { if (active) setError(true); });
    return () => {
      cancelCardPan();
      active = false; resize?.disconnect(); listeners.forEach(listener => listener.remove());
      if (redrawOnResize) window.removeEventListener('resize', redrawOnResize);
      disposeStations?.();
      refreshStations.current = null;
      overlay.current?.setMap(null); overlay.current = null;
      map.current = null;
      if (callbacks.gm_authFailure === authFailure) callbacks.gm_authFailure = previousAuthFailure;
    };
  }, [key, version, retry, cancelCardPan]);
  useEffect(() => {
    if (!ready || !map.current || props.active === false || !props.focusBounds || !host.current?.clientWidth || focusedBounds.current === props.focusBounds) return;
    cancelCardPan();
    map.current.fitBounds(literalBounds(props.focusBounds), 36);
    focusedBounds.current = props.focusBounds;
  }, [ready, props.focusBounds, props.active, cancelCardPan]);
  useEffect(() => {
    const point = props.locationFocus;
    if (!ready || !map.current || props.active === false || !point || !host.current?.clientWidth || focusedLocation.current === point) return;
    cancelCardPan();
    const [lng, lat] = point.areaBounds ? boundsCenter(point.areaBounds) : [point.longitude, point.latitude];
    map.current.setCenter({ lat, lng });
    map.current.setZoom(12);
    focusedLocation.current = point;
  }, [ready, props.locationFocus, props.active, cancelCardPan]);
  useEffect(() => {
    const focus = props.zoomFocus;
    if (!ready || !map.current || props.active === false || !focus || !host.current?.clientWidth || focusedZoom.current === focus) return;
    cancelCardPan();
    if (focus.center) map.current.setCenter({ lng: focus.center[0], lat: focus.center[1] });
    map.current.setZoom(focus.zoom);
    focusedZoom.current = focus;
  }, [ready, props.zoomFocus, props.active, cancelCardPan]);
  useEffect(() => {
    if (!ready || !map.current) return;
    shapes.current = props.snapshot.features.map(feature => {
      const areaId = areaIds.get(feature.id) ?? feature.id;
      // A Maps polygon accepts disjoint outer rings and oppositely wound holes.
      const shape = new google.maps.Polygon({
        map: map.current, clickable: true,
        paths: polygons(feature.geometry).flatMap(rings => rings.map(ring => ring.map(([lng, lat]) => ({ lat, lng })))),
      });
      shape.addListener('click', () => latest.current.onSelect(areaId));
      return { shape, areaId, hasOutline: feature.id === areaId };
    });
    return () => {
      for (const { shape } of shapes.current) {
        google.maps.event.clearInstanceListeners(shape);
        shape.setMap(null);
      }
      shapes.current = [];
    };
  }, [ready, props.snapshot.features, areaIds]);
  useEffect(() => {
    for (const { shape, areaId, hasOutline } of shapes.current) {
      const selected = areaId === props.selected;
      shape.setOptions({
        strokeColor: selected ? '#D38B00' : '#3F83BE', strokeWeight: hasOutline ? (selected ? 2.5 : 1) : 0,
        fillColor: selected ? '#FFD166' : '#348EF0', fillOpacity: selected ? 0.33 : 0.12,
        zIndex: selected ? 1 : 0,
      });
    }
  }, [ready, props.snapshot.features, areaIds, props.selected]);
  useEffect(() => {
    if (ready) refreshStations.current?.();
  }, [ready, props.active, props.selected, boundary]);
  useEffect(() => {
    if (!overlay.current || !ready) return;
    overlay.current.setLabels(mapLabels(props.snapshot, props.selected), props.selected, level, !!props.hasLocationControl);
  }, [ready, props.snapshot, props.selected, level, props.hasLocationControl]);
  return <View style={styles.fill}>
    <div ref={host} data-pull-refresh-ignore aria-label="Philippine fuel price map by geographic level" style={{ height: '100%', width: '100%' }} />
    {(!key || error || !ready) && <View style={styles.message}>
      <Text style={styles.text}>{!key ? 'The map is not available in this build.' : error ? 'The map could not load. Check your connection and retry.' : 'Loading map…'}</Text>
      {key && error && <Pressable accessibilityRole="button" onPress={() => setRetry(value => value + 1)} style={styles.retry}><Text style={styles.text}>Retry map</Text></Pressable>}
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  fill: { flex: 1 }, message: { position: 'absolute', top: 12, left: 12, right: 12, padding: 14, backgroundColor: '#243142', gap: 8 },
  text: { color: '#EDF2F8', textAlign: 'center' }, retry: { alignSelf: 'center', padding: 10, backgroundColor: '#354B64', borderRadius: 8 },
});
