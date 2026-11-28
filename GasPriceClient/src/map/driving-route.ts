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

export async function fetchDrivingRoute(origin: Point, destination: Point, signal: AbortSignal): Promise<DrivingRoute> {
  const key = process.env.EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY?.trim();
  if (!key) throw new Error('Routing is not configured');
  const query = new URLSearchParams({
    waypoints: [origin, destination].map(([lng, lat]) => `${lat},${lng}`).join('|'),
    mode: 'drive', units: 'metric', format: 'geojson', apiKey: key,
  });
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
