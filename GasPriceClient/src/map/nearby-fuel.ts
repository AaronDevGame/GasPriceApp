import { getDoePriceBrowse } from '@/fuel/api';
import { locationForCity, sameLocation } from '@/fuel/selection';
import { mapCache } from './cache';
import { fetchDrivingDistances, type DrivingDistance } from './driving-route';
import { intersects } from './geometry';
import { estimatedStationSource, type StationPriceSource } from './station-prices';
import { cityForStation, drivingCandidates, type StationMarker } from './stations';
import type { City, GeographicIndex, Point } from './types';

export type NearbyStation = DrivingDistance & { station: StationMarker; city?: City };

export async function findNearbyStations(index: GeographicIndex, origin: Point, limit: number, signal: AbortSignal) {
  const { bounds, stations } = drivingCandidates(origin, limit);
  const distances = await fetchDrivingDistances(origin, stations.map(({ lng, lat }) => [lng, lat]), signal);
  if (signal.aborted) return [];
  const withinDrive = stations.flatMap((station, i) => {
    const distance = distances.get(i);
    return distance && distance.distanceMeters <= limit ? [{ station, ...distance }] : [];
  });
  if (!withinDrive.length) return [];
  const cities = index.cities.filter(city => intersects(city.bbox, bounds));
  await mapCache.loadBoundaries(cities).catch(() => { /* Cached boundaries still identify part of the search area. */ });
  return withinDrive.map(({ station, ...distance }): NearbyStation => ({
    station, ...distance, city: cityForStation(station, cities, id => mapCache.feature(id, index.version)),
  }));
}

export async function loadNearbyPrices(
  cities: City[], signal: AbortSignal, onSource: (source: StationPriceSource) => void,
) {
  // Reuse the map's batched estimates; hydrate recent reported company ranges only where needed.
  await mapCache.loadPrices(cities).catch(() => { /* Use any cached estimates and try the DOE reports. */ });
  let incomplete = false;
  const reported: City[] = [];
  for (const city of cities) {
    if (signal.aborted) return false;
    const report = mapCache.price(city.id);
    const source = estimatedStationSource(report);
    if (source) onSource(source);
    else if (!report || (report.priceKind === 'doe_reported' && !report.isOutdated)) reported.push(city);
  }
  for (const city of reported) {
    if (signal.aborted) return false;
    const location = locationForCity(city);
    try {
      const { selected } = await getDoePriceBrowse(location);
      if (signal.aborted) return false;
      if (selected?.city && selected.province && selected.scope !== 'province' &&
          sameLocation(location, { city: selected.city, province: selected.province })) {
        onSource({ cityId: city.id, prices: selected.prices, label: 'DOE city range' });
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'status' in error && error.status === 404)) incomplete = true;
    }
  }
  return incomplete;
}
