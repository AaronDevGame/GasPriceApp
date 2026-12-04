import data from './data/fuel-stations.json';
import { containsFeature, MAX_ZOOM, MY_LOCATION_ZOOM, TRAFFIC_STREET_ZOOM, world } from './geometry';
import { stationPinLayout, stationPinMaxWidth, stationPinRectangle, stationPinsOverlap, stationSinglePinRectangle } from './station-pin';
import type { Bounds, City, Feature, Point, Viewport } from './types';

export type Station = { id: string; name: string; lat: number; lng: number };
export type StationMarker = Station & { count: number; members?: Station[]; closeUp?: true };

const stationPins: StationMarker[] = data.map(station => ({ ...station, count: 1 }));
const projectedPins = stationPins.map(station => ({ station, point: world([station.lng, station.lat]) }));

type ProjectedPin = typeof projectedPins[number];
let cachedCity: { boundary: Feature; pins: ProjectedPin[] } | undefined;
const mapClusters = new Map<number, StationMarker[]>();
const closeUpClusters = new Map<number, StationMarker[]>();
const closeUpPins = new WeakMap<StationMarker, StationMarker>();

export function stationBoundary(features: readonly Feature[], selected: string | null) {
  return features.find(feature => 'cityId' in feature.properties && feature.properties.cityId === selected);
}

function withinBounds({ lng, lat }: Station, [west, south, east, north]: Bounds) {
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

function cityClustersAtZoom(pins: ProjectedPin[], zoom: number): StationMarker[] {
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

function closeUpClustersAtZoom(pins: ProjectedPin[], zoom: number): StationMarker[] {
  type Group = {
    marker: StationMarker;
    point: Point;
    rectangle: ReturnType<typeof stationPinRectangle>;
    column: number;
    row: number;
  };
  const scale = 256 * 2 ** zoom;
  // A cell spans the widest pin plus room for its offset anchor and the gap.
  const cell = stationPinMaxWidth * 2;
  const grid = new Map<string, Set<Group>>();
  const groups = new Set<Group>();
  const key = (column: number, row: number) => `${column}/${row}`;
  const rectangleFor = (marker: StationMarker, point: Point) => stationPinRectangle(point, stationPinLayout(marker));

  function nearestOverlap(group: Group) {
    let nearest: Group | undefined;
    let nearestDistance = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const neighbors = grid.get(key(group.column + dx, group.row + dy));
        if (!neighbors) continue;
        for (const candidate of neighbors) {
          if (candidate === group || !stationPinsOverlap(group.rectangle, candidate.rectangle,
            group.marker.count === 1 && candidate.marker.count === 1)) continue;
          const distance = Math.hypot(group.point[0] - candidate.point[0], group.point[1] - candidate.point[1]);
          if (distance < nearestDistance) {
            nearest = candidate;
            nearestDistance = distance;
          }
        }
      }
    }
    return nearest;
  }

  for (const { station, point: [x, y] } of pins) {
    const point: Point = [x * scale, y * scale];
    const single = { marker: station, point, rectangle: stationSinglePinRectangle(point),
      column: Math.floor(point[0] / cell), row: Math.floor(point[1] / cell) };
    const group = nearestOverlap(single);
    if (!group) {
      const cellKey = key(single.column, single.row);
      const neighbors = grid.get(cellKey) ?? new Set<Group>();
      neighbors.add(single);
      grid.set(cellKey, neighbors);
      groups.add(single);
      continue;
    }
    // Keep the existing anchor. Check the larger footprint after each merge.
    const members = [...(group.marker.members ?? [group.marker]), station];
    for (;;) {
      const anchor = members[0];
      group.marker = { ...anchor, id: `group:${anchor.id}`, count: members.length, members, closeUp: true };
      group.rectangle = rectangleFor(group.marker, group.point);
      const overlap = nearestOverlap(group);
      if (!overlap) break;
      members.push(...(overlap.marker.members ?? [overlap.marker]));
      grid.get(key(overlap.column, overlap.row))?.delete(overlap);
      groups.delete(overlap);
    }
  }
  return Array.from(groups, ({ marker }) => marker);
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

function shouldUseCloseUpGrouping({ zoom, bounds: [west, south, east, north] }: Viewport, showsTraffic: boolean) {
  if (zoom <= TRAFFIC_STREET_ZOOM) return false;
  if (showsTraffic || zoom >= MY_LOCATION_ZOOM) return true;
  const metersPerDegree = 111_195;
  const longitudeScale = Math.cos((north + south) * Math.PI / 360);
  return Math.max((east - west) * longitudeScale, north - south) * metersPerDegree <= 5_000;
}

export function stationMarkers(view: Viewport | null, padding = 0, showsTraffic = false): StationMarker[] {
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
  const closeUp = shouldUseCloseUpGrouping(view, showsTraffic);
  const cache = closeUp ? closeUpClusters : mapClusters;
  const stepsPerZoom = closeUp ? 4 : 2;
  const zoom = Math.floor(Math.min(view.zoom, MAX_ZOOM) * stepsPerZoom) / stepsPerZoom;
  let groups = cache.get(zoom);
  if (!groups) {
    groups = (closeUp ? closeUpClustersAtZoom : cityClustersAtZoom)(projectedPins, zoom);
    if (cache.size >= 4) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(zoom, groups);
  }
  // Keep the anchor and membership fixed while panning, then cull the whole pin.
  const visible = groups.filter(group => withinBounds(group, bounds));
  if (!closeUp) return visible;
  return visible.map(marker => {
    if (marker.count > 1) return marker;
    let single = closeUpPins.get(marker);
    if (!single) {
      single = { ...marker, closeUp: true };
      closeUpPins.set(marker, single);
    }
    return single;
  });
}

export function stationOverlayCandidates(view: Viewport, showsTraffic?: boolean) {
  // Include anchors just outside the map so their cards and pins can clip naturally.
  return stationMarkers(view, Math.max(view.width, view.height) + stationPinMaxWidth, showsTraffic);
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
  const id = selection.id.replace(/^group:/, '');
  return station.id.replace(/^group:/, '') === id ||
    (selection.count === 1 && !!station.members?.some(member => member.id === id));
}
