import type { Point } from './types';

export type DrivingRoute = {
  origin: Point;
  destination: Point;
  segments: Point[][];
  distanceMeters: number;
  durationSeconds: number;
};

export const routingConfigured = !!process.env.EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY?.trim();
export const routeColor = '#185ABC';
// Leave room for the location controls, attribution, and open station card.
export const routePadding = { top: 68, right: 48, bottom: 278, left: 48 };
export const rankedRoutePadding = { ...routePadding, bottom: 58 };
export const routeRanks = [
  { label: '1st', color: routeColor },
  { label: '2nd', color: '#087F72' },
  { label: '3rd', color: '#8247B8' },
] as const;

export type RankedRoutes = {
  origin: Point;
  stations: readonly { destination: Point; route?: DrivingRoute }[];
};

export function mapRouteGeometry(route?: DrivingRoute, ranked?: RankedRoutes) {
  const stations = ranked?.stations ?? (route ? [{ destination: route.destination, route }] : []);
  const origin = ranked?.origin ?? route?.origin;
  const destinations = stations.map(({ destination }) => destination);
  const segments = stations.flatMap(({ route }, index) => (route?.segments ?? []).map(points => ({
    points, color: routeRanks[index]?.color ?? routeColor, zIndex: ranked ? 7 - index : 5,
  })));
  return { segments, points: origin ? [origin, ...destinations, ...segments.flatMap(segment => segment.points)] : [] };
}

type RouteResponse = {
  features?: {
    geometry?: { type?: string; coordinates?: unknown };
    properties?: { distance?: number; time?: number };
  }[];
};

function isPoint(value: unknown): value is Point {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Math.abs(value[0]) <= 180 &&
    Number.isFinite(value[1]) && Math.abs(value[1]) <= 90;
}

export async function fetchDrivingRoute(origin: Point, destination: Point, signal: AbortSignal,
  preference?: 'short'): Promise<DrivingRoute> {
  const key = process.env.EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY?.trim();
  if (!key) throw new Error('Routing is not configured');
  const query = new URLSearchParams({
    waypoints: [origin, destination].map(([lng, lat]) => `${lat},${lng}`).join('|'),
    mode: 'drive', units: 'metric', format: 'geojson', apiKey: key,
  });
  if (preference) query.set('type', preference);
  const response = await fetch(`https://api.geoapify.com/v1/routing?${query}`, { signal });
  if (!response.ok) throw new Error('Routing service unavailable');
  const data: RouteResponse | null = await response.json();
  const feature = data?.features?.[0];
  const segments = feature?.geometry?.coordinates;
  const { distance, time } = feature?.properties ?? {};
  if (feature?.geometry?.type !== 'MultiLineString' ||
      !Array.isArray(segments) || !segments.length ||
      !segments.every(segment => Array.isArray(segment) && segment.length >= 2 && segment.every(isPoint)) ||
      distance === undefined || !Number.isFinite(distance) || distance < 0 ||
      time === undefined || !Number.isFinite(time) || time < 0) {
    throw new Error('No driving route returned');
  }
  return { origin, destination, segments, distanceMeters: distance, durationSeconds: time };
}

export function drivingRouteSummary({ distanceMeters, durationSeconds }: DrivingRoute): string {
  const meters = Math.round(distanceMeters).toLocaleString('en-PH');
  const minutes = Math.ceil(durationSeconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const duration = durationSeconds < 60 ? '<1 min' :
    hours === 0 ? `${minutes} min` : remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
  return `${meters} m · Est. ${duration} by car`;
}

export type DrivingDistance = Pick<DrivingRoute, 'distanceMeters' | 'durationSeconds'>;

export async function fetchDrivingDistances(origin: Point, destinations: readonly Point[], signal: AbortSignal) {
  const key = process.env.EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY?.trim();
  if (!key) throw new Error('Routing is not configured');
  const distances = new Map<number, DrivingDistance>();
  const batchSize = 1000;
  for (let start = 0; start < destinations.length; start += batchSize) {
    const targets = destinations.slice(start, start + batchSize).map(location => ({ location }));
    const response = await fetch(`https://api.geoapify.com/v1/routematrix?${new URLSearchParams({ apiKey: key })}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ mode: 'drive', type: 'short', units: 'metric', sources: [{ location: origin }], targets }),
    });
    if (!response.ok) throw new Error('Routing service unavailable');
    const data: { sources_to_targets?: { target_index: number; distance: number | null; time: number | null }[][] } | null = await response.json();
    const results = data?.sources_to_targets?.[0];
    if (!Array.isArray(results) || results.length !== targets.length ||
        new Set(results.map(result => result?.target_index)).size !== targets.length ||
        results.some(result => !result || !Number.isInteger(result.target_index) ||
          result.target_index < 0 || result.target_index >= targets.length)) {
      throw new Error('Invalid route matrix');
    }
    for (const { target_index, distance, time } of results) {
      if (distance !== null && time !== null && Number.isFinite(distance) && distance >= 0 &&
          Number.isFinite(time) && time >= 0) {
        distances.set(start + target_index, { distanceMeters: distance, durationSeconds: time });
      }
    }
  }
  return distances;
}
