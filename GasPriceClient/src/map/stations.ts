import data from './data/fuel-stations.json';
import { containsFeature, MAX_ZOOM, world } from './geometry';
import type { Bounds, City, Feature, Point, Viewport } from './types';

export type Station = { id: string; name: string; lat: number; lng: number };
export type StationMarker = Station & { count: number; members?: Station[] };

const stationPins: StationMarker[] = data.map(station => ({ ...station, count: 1 }));
const projectedPins = stationPins.map(station => ({ station, point: world([station.lng, station.lat]) }));

type ProjectedPin = typeof projectedPins[number];
let cachedCity: { boundary: Feature; pins: ProjectedPin[] } | undefined;
const mapClusters = new Map<number, StationMarker[]>();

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
  if (view.zoom >= MAX_ZOOM) return stationPins.filter(station => withinBounds(station, bounds));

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
