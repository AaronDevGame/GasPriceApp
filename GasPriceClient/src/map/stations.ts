import data from './data/fuel-stations.json';
import { MAX_ZOOM, world } from './geometry';
import type { Viewport } from './types';

type Station = { id: string; name: string; lat: number; lng: number };
type Group = Station & { count: number };

let cachedClusters: { zoom: number; groups: Group[] } | undefined;
const stationPins: Group[] = data.map(station => ({ ...station, count: 1 }));
const projectedPins = stationPins.map(station => ({ station, point: world([station.lng, station.lat]) }));

function clustersAtZoom(zoom: number): Group[] {
  if (cachedClusters?.zoom === zoom) return cachedClusters.groups;
  // Keep more space between markers at city zoom, then open up the map at street zoom.
  const spacing = Math.max(42, Math.min(120, 120 - (zoom - 12) * 20));
  const cell = spacing / (256 * 2 ** zoom);
  const grid = new Map<string, { group: Group; x: number; y: number }>();
  const groups: Group[] = [];
  for (const { station, point: [x, y] } of projectedPins) {
    const column = Math.floor(x / cell);
    const row = Math.floor(y / cell);
    let nearest: Group | undefined;
    let nearestDistance = cell;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const candidate = grid.get(`${column + dx}/${row + dy}`);
        if (!candidate) continue;
        const distance = Math.max(Math.abs(x - candidate.x), Math.abs(y - candidate.y));
        if (distance < nearestDistance) {
          nearest = candidate.group;
          nearestDistance = distance;
        }
      }
    }
    if (nearest) {
      nearest.count++;
    } else {
      // A fixed station anchor keeps markers apart and stable as the viewport moves.
      const group = { ...station, id: `group:${station.id}` };
      grid.set(`${column}/${row}`, { group, x, y });
      groups.push(group);
    }
  }
  cachedClusters = { zoom, groups };
  return groups;
}

export function stationMarkers(view: Viewport | null): Group[] {
  if (!view) return [];
  const [west, south, east, north] = view.bounds;
  const markers = view.zoom >= MAX_ZOOM ? stationPins : clustersAtZoom(Math.floor(view.zoom * 2) / 2);
  return markers.filter(({ lng, lat }) => lng >= west && lng <= east && lat >= south && lat <= north);
}

export const stationClusterZoom = (zoom: number) => Math.min(MAX_ZOOM, zoom + 1.5);

export function stationDirections(station: Station) {
  return 'https://www.google.com/maps/dir/?api=1&destination=' + station.lat + ',' + station.lng;
}
