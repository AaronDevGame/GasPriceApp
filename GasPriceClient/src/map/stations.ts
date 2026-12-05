import data from './data/fuel-stations.json';
import { boundsCenter, containsFeature, fitZoom, MAX_ZOOM, STATION_STREET_ZOOM, world } from './geometry';
import { stationPinLayout, stationPinMaxWidth, stationPinRectangle, stationPinsOverlap, stationSinglePinRectangle } from './station-pin';
import type { Bounds, City, Feature, Point, Viewport } from './types';

export type Station = { id: string; name: string; lat: number; lng: number };
export type StationMarker = Station & { count: number; members?: Station[]; street?: true; pinPoint?: Point };
export type StationExpansion = { center: Point; zoom: number; pins: StationMarker[] };

export const stationPinPoint = (station: StationMarker): Point => station.pinPoint ?? [station.lng, station.lat];

export function expandStationGroup(station: StationMarker, viewport: Viewport): StationExpansion | undefined {
  const members = station.members;
  if (!members || members.length < 2 || members.length > 3) return;
  const longitudes = members.map(member => member.lng);
  const latitudes = members.map(member => member.lat);
  const bounds: Bounds = [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)];
  const padding = Math.min(64, viewport.width / 5, viewport.height / 5);
  const zoom = Math.max(viewport.zoom, fitZoom(bounds, viewport.width, viewport.height, padding));
  const scale = 256 * 2 ** zoom;
  const placed: ReturnType<typeof stationSinglePinRectangle>[] = [];
  const pins = [...members].sort((a, b) => a.lng - b.lng).map((member): StationMarker => {
    const [x, y] = world([member.lng, member.lat]);
    const pin = stationSinglePinRectangle([x * scale, y * scale]);
    const originalX = pin.x;
    // Give overlapping markers separate tap targets while keeping their real coordinates for directions.
    for (const other of placed) {
      if (Math.abs(pin.y - other.y) < pin.height + 4) {
        pin.x = Math.max(pin.x, other.x + pin.width + 8);
      }
    }
    placed.push(pin);
    const lngOffset = (pin.x - originalX) * 360 / scale;
    return { ...member, count: 1, street: true, pinPoint: [member.lng + lngOffset, member.lat] };
  });
  const center = boundsCenter([bounds[0], bounds[1], Math.max(...pins.map(pin => stationPinPoint(pin)[0])), bounds[3]]);
  return { center, zoom, pins };
}

const stationPins: StationMarker[] = data.map(station => ({ ...station, count: 1 }));
const projectedPins = stationPins.map((station, order) => ({ station, order, point: world([station.lng, station.lat]) }));

type ProjectedPin = typeof projectedPins[number];
let cachedCity: { boundary: Feature; pins: ProjectedPin[] } | undefined;
const mapClusters = new Map<number, StationMarker[]>();
// Include every anchor that could touch even the widest group at the lowest street zoom.
const streetCell = (stationPinMaxWidth + 4) / (256 * 2 ** STATION_STREET_ZOOM);
const streetKey = (column: number, row: number) => `${column}/${row}`;
const streetComponents = new Map<ProjectedPin, ProjectedPin[]>();
const streetCache = new Map<number, Map<ProjectedPin[], Map<ProjectedPin, StationMarker>>>();
let streetGrid: Map<string, ProjectedPin[]> | undefined;

export function stationBoundary(features: readonly Feature[], selected: string | null) {
  return features.find(feature => 'cityId' in feature.properties && feature.properties.cityId === selected);
}

function withinBounds({ lng, lat }: Station, [west, south, east, north]: Bounds) {
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

function clustersAtZoom(pins: ProjectedPin[], zoom: number): StationMarker[] {
  // Keep more space between markers at city zoom, then open up the map at street zoom.
  const spacing = Math.max(42, Math.min(120, 120 - (zoom - 12) * 20));
  const cell = spacing / (256 * 2 ** zoom);
  const grid = new Map<string, { group: StationMarker; anchor: Station; x: number; y: number }>();
  const groups: StationMarker[] = [];
  for (const { station, point: [x, y] } of pins) {
    const column = Math.floor(x / cell);
    const row = Math.floor(y / cell);
    let nearest: { group: StationMarker; anchor: Station } | undefined;
    let nearestDistance = cell;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const candidate = grid.get(`${column + dx}/${row + dy}`);
        if (!candidate) continue;
        const distance = Math.max(Math.abs(x - candidate.x), Math.abs(y - candidate.y));
        if (distance < nearestDistance) {
          nearest = candidate;
          nearestDistance = distance;
        }
      }
    }
    if (nearest) {
      const { group, anchor } = nearest;
      (group.members ??= [anchor]).push(station);
      group.count++;
    } else {
      // A fixed station anchor keeps markers apart and stable as the viewport moves.
      const group = { ...station, id: `group:${station.id}` };
      grid.set(`${column}/${row}`, { group, anchor: station, x, y });
      groups.push(group);
    }
  }
  return groups;
}

function streetNeighbors(start: ProjectedPin) {
  const existing = streetComponents.get(start);
  if (existing) return existing;
  if (!streetGrid) {
    streetGrid = new Map();
    for (const pin of projectedPins) {
      const [x, y] = pin.point;
      const key = streetKey(Math.floor(x / streetCell), Math.floor(y / streetCell));
      const cell = streetGrid.get(key);
      if (cell) cell.push(pin);
      else streetGrid.set(key, [pin]);
    }
  }
  // Expand the whole neighborhood once so panning cannot change its grouping.
  const pins = [start];
  streetComponents.set(start, pins);
  for (const { point: [x, y] } of pins) {
    const column = Math.floor(x / streetCell);
    const row = Math.floor(y / streetCell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const neighbors = streetGrid.get(streetKey(column + dx, row + dy)) ?? [];
        for (const neighbor of neighbors) {
          if (streetComponents.has(neighbor)) continue;
          const [otherX, otherY] = neighbor.point;
          if (Math.max(Math.abs(otherX - x), Math.abs(otherY - y)) >= streetCell) continue;
          streetComponents.set(neighbor, pins);
          pins.push(neighbor);
        }
      }
    }
  }
  return pins.sort((a, b) => a.order - b.order);
}

function streetGroups(pins: ProjectedPin[], zoom: number) {
  const scale = 256 * 2 ** zoom;
  const groups: { marker: StationMarker; anchor: ProjectedPin; point: Point; rectangle: ReturnType<typeof stationPinRectangle> }[] = [];
  for (const pin of pins) {
    const { station, point: [x, y] } = pin;
    const point: Point = [x * scale, y * scale];
    const rectangle = stationSinglePinRectangle(point);
    let nearest: typeof groups[number] | undefined;
    let nearestDistance = Infinity;
    for (const group of groups) {
      if (!stationPinsOverlap(rectangle, group.rectangle, group.marker.count === 1)) continue;
      const distance = Math.hypot(point[0] - group.point[0], point[1] - group.point[1]);
      if (distance >= nearestDistance) continue;
      nearest = group;
      nearestDistance = distance;
    }
    if (!nearest) {
      groups.push({ marker: { ...station, id: `group:${station.id}`, street: true }, anchor: pin, point, rectangle });
      continue;
    }
    const members = [...(nearest.marker.members ?? [nearest.anchor.station]), station];
    for (;;) {
      nearest.marker = { ...nearest.marker, count: members.length, members };
      nearest.rectangle = stationPinRectangle(nearest.point, stationPinLayout(nearest.marker));
      const overlap = groups.findIndex(group => group !== nearest &&
        stationPinsOverlap(nearest.rectangle, group.rectangle, false));
      if (overlap < 0) break;
      const [absorbed] = groups.splice(overlap, 1);
      members.push(...(absorbed.marker.members ?? [absorbed.anchor.station]));
    }
  }
  return new Map(groups.map(({ anchor, marker }) => [anchor, marker]));
}

function streetMarkers(bounds: Bounds, zoom: number) {
  let cache = streetCache.get(zoom);
  if (!cache) {
    if (streetCache.size >= 4) {
      const oldest = streetCache.keys().next();
      if (!oldest.done) streetCache.delete(oldest.value);
    }
    cache = new Map();
    streetCache.set(zoom, cache);
  }
  // Only lay out neighborhoods with an anchor candidate within the padded viewport.
  const markers: StationMarker[] = [];
  for (const pin of projectedPins) {
    if (!withinBounds(pin.station, bounds)) continue;
    const neighborhood = streetNeighbors(pin);
    let groups = cache.get(neighborhood);
    if (!groups) {
      groups = streetGroups(neighborhood, zoom);
      cache.set(neighborhood, groups);
    }
    const marker = groups.get(pin);
    if (marker) markers.push(marker);
  }
  return markers;
}

function cityPins(boundary: Feature, cityBounds: Bounds) {
  if (cachedCity?.boundary !== boundary) {
    const pins = projectedPins.filter(({ station }) =>
      withinBounds(station, cityBounds) && containsFeature(boundary, [station.lng, station.lat]));
    cachedCity = { boundary, pins };
  }
  return cachedCity;
}

export function cityStations(boundary: Feature, cityBounds: Bounds) {
  return cityPins(boundary, cityBounds).pins.map(({ station }) => station);
}

export function stationMarkers(view: Viewport | null, padding = 0): StationMarker[] {
  if (!view) return [];
  let bounds = view.bounds;
  if (padding && view.width > 0 && view.height > 0) {
    const [west, south, east, north] = bounds;
    const longitudePadding = (east - west) * padding / view.width;
    const northY = world([west, north])[1];
    const southY = world([east, south])[1];
    const latitudePadding = (southY - northY) * padding / view.height;
    const latitudeAt = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
    bounds = [west - longitudePadding, latitudeAt(southY + latitudePadding),
      east + longitudePadding, latitudeAt(northY - latitudePadding)];
  }
  if (view.zoom >= STATION_STREET_ZOOM) return streetMarkers(bounds, Math.floor(Math.min(view.zoom, MAX_ZOOM) * 8) / 8);

  const zoom = Math.floor(view.zoom * 2) / 2;
  let groups = mapClusters.get(zoom);
  if (!groups) {
    groups = clustersAtZoom(projectedPins, zoom);
    if (mapClusters.size >= 4) {
      const oldest = mapClusters.keys().next();
      if (!oldest.done) mapClusters.delete(oldest.value);
    }
    mapClusters.set(zoom, groups);
  }
  // Keep the anchor and membership fixed while panning, then cull the whole pin.
  return groups.filter(group => withinBounds(group, bounds));
}

export function stationOverlayCandidates(view: Viewport, expansion?: StationExpansion) {
  // Include anchors just outside the map so their cards and pins can clip naturally.
  const markers = stationMarkers(view, Math.max(view.width, view.height) + stationPinMaxWidth);
  if (!expansion || view.zoom < expansion.zoom - 0.125) return markers;
  const ids = new Set(expansion.pins.map(pin => pin.id));
  const result = markers.flatMap((marker): StationMarker[] => {
    if (!marker.members) return ids.has(marker.id.replace(/^group:/, '')) ? [] : [marker];
    const members = marker.members.filter(member => !ids.has(member.id));
    if (members.length === marker.members.length) return [marker];
    if (!members.length) return [];
    return [{ ...members[0], id: `group:${members[0].id}`, count: members.length,
      members: members.length > 1 ? members : undefined, street: marker.street }];
  });
  return [...result, ...expansion.pins];
}

export function cityForStation(station: Station, cities: readonly City[], feature: (id: string) => Feature | undefined) {
  const point: Point = [station.lng, station.lat];
  return cities.find(city => {
    if (!withinBounds(station, city.bbox)) return false;
    const boundary = feature(city.id);
    return !!boundary && containsFeature(boundary, point);
  });
}

export function drivingCandidates([lng, lat]: Point, distanceMeters: number) {
  // Use an enclosing box only to rule out stations that cannot be within the road limit.
  const latitudeMargin = (distanceMeters + 250) / 110_000;
  const longitudeMargin = latitudeMargin / Math.cos((Math.abs(lat) + latitudeMargin) * Math.PI / 180);
  const bounds: Bounds = [lng - longitudeMargin, lat - latitudeMargin, lng + longitudeMargin, lat + latitudeMargin];
  return { bounds, stations: stationPins.filter(station => withinBounds(station, bounds)) };
}

export const stationClusterZoom = (zoom: number) => Math.min(MAX_ZOOM, zoom + 1.5);

export function stationDirections(station: Station) {
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + station.lat + ',' + station.lng;
}

export function isSelectedStation(station: StationMarker, selection?: StationMarker | null) {
  if (!selection) return false;
  if (selection.count > 1) return station.id === selection.id;
  const id = selection.id.replace(/^group:/, '');
  return station.id.replace(/^group:/, '') === id || !!station.members?.some(member => member.id === id);
}
