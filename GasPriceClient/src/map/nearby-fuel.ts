import { getDoePriceBrowse } from '@/fuel/api';
import { locationForCity, sameLocation } from '@/fuel/selection';
import { stationBrand } from '@/fuel/station-brands';
import { companyKey } from '@/fuel/weekly-adjustment-estimate';
import { mapCache } from './cache';
import { fetchDrivingDistances, fetchDrivingRoute, routeRanks, type DrivingDistance, type RankedRoutes } from './driving-route';
import { intersects } from './geometry';
import { estimatedStationSource, lookupForSource, type StationPriceSource } from './station-prices';
import { cityForStation, drivingCandidates, type StationMarker } from './stations';
import type { City, GeographicIndex, Point } from './types';

export type NearbyStation = DrivingDistance & { station: StationMarker; city?: City };
export const cheapestDriveLimitKm = 3;

export async function findCheapestNearby(index: GeographicIndex, origin: Point, signal: AbortSignal,
  currentSource?: StationPriceSource) {
  const limitMeters = cheapestDriveLimitKm * 1000;
  const nearby = await findNearbyStations(index, origin, limitMeters, signal);
  const cities = new Map(nearby.flatMap(({ city }) => city && city.id !== currentSource?.cityId ? [[city.id, city] as const] : []));
  const sources = new Map<string, StationPriceSource>();
  const incomplete = await loadNearbyPrices([...cities.values()], signal, source => sources.set(source.cityId, source));
  if (currentSource) sources.set(currentSource.cityId, currentSource);
  const priced = nearby.flatMap(row => {
    const source = row.city && sources.get(row.city.id);
    const company = source && lookupForSource(source)(row.station.name);
    const price = company?.rows
      .find(({ range }) => range?.fuelGrade === 'RON 91')?.range?.minPricePerLiter;
    return source && company && price !== undefined && Number.isFinite(price) && price > 0
      ? [{ ...row, source, price, company: companyKey(stationBrand(company.name).name) }] : [];
  }).sort((a, b) => a.distanceMeters - b.distanceMeters || a.price - b.price || a.station.id.localeCompare(b.station.id));
  const closestByCompany = new Map<string, (typeof priced)[number]>();
  for (const row of priced) {
    if (!closestByCompany.has(row.company)) closestByCompany.set(row.company, row);
  }
  const ranked = [...closestByCompany.values()].sort((a, b) => a.price - b.price || a.distanceMeters - b.distanceMeters)
    .slice(0, routeRanks.length);
  if (signal.aborted) throw new Error('Nearby search canceled');
  const stations = await Promise.all(ranked.map(async row => {
    const destination: Point = [row.station.lng, row.station.lat];
    const route = await fetchDrivingRoute(origin, destination, signal, 'short').catch(() => undefined);
    return { ...row, destination, route, distanceMeters: route?.distanceMeters ?? row.distanceMeters };
  }));
  const withinLimit = stations.filter(station => station.distanceMeters <= limitMeters);
  return { origin, stations: withinLimit, incomplete } satisfies RankedRoutes & { incomplete: boolean };
}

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
