import { companyFuelGrades, companyPriceLabel } from '@/fuel/company-prices';
import { companyKey } from '@/fuel/weekly-adjustment-estimate';
import { stationPinLayout } from './station-pin';
import type { Station, StationMarker } from './stations';
import type { CityPrices, CompanyPrice, Point } from './types';

export type StationPriceSource = {
  cityId: string;
  prices: readonly CompanyPrice[];
  label: 'City estimate' | 'DOE city range';
};
export type StationPricing = {
  source?: StationPriceSource;
  priceFor?: (station: Station) => StationPriceSource | undefined;
  selection?: StationMarker | null;
  lookup: ReturnType<typeof stationPriceLookup>;
  open(station: StationMarker): void;
};

export const stationPricesUnavailable = 'Prices unavailable';

export function estimatedStationSource(report?: CityPrices): StationPriceSource | undefined {
  return report?.estimatedCompanyPrices?.length
    ? { cityId: report.cityId, prices: report.estimatedCompanyPrices, label: 'City estimate' }
    : undefined;
}

export function stationCompanyPrice(station: Station, { source, priceFor, lookup }: Pick<StationPricing, 'source' | 'priceFor' | 'lookup'>) {
  if (!priceFor) return { source, company: lookup(station.name) };
  const matched = priceFor(station);
  return { source: matched, company: matched && lookupForSource(matched)(station.name) };
}

const lookups = new WeakMap<readonly CompanyPrice[], ReturnType<typeof stationPriceLookup>>();
export function lookupForSource(source: StationPriceSource) {
  let lookup = lookups.get(source.prices);
  if (!lookup) {
    lookup = stationPriceLookup(source.prices);
    lookups.set(source.prices, lookup);
  }
  return lookup;
}

export function hasStationPrices(station: StationMarker, pricing: StationPricing) {
  return (station.members ?? [station]).some(member => {
    const { source, company } = stationCompanyPrice(member, pricing);
    return !!source && !!company;
  });
}

export function stationPinOpensDetails(station: StationMarker, pricing?: StationPricing) {
  return !!pricing && (station.count === 1 || stationPinLayout(station).pins.length > 0 ||
    (stationHasCard(station) && hasStationPrices(station, pricing)));
}

export function stationPinTitle(station: StationMarker, pricing?: StationPricing) {
  if (station.count === 1) return `${station.name}. View station details`;
  return `${station.count} fuel stations. ${stationPinOpensDetails(station, pricing) ? 'View station details' : 'Zoom in'}`;
}

export function stationCard(station: StationMarker, pricing: StationPricing) {
  const names = (station.members ?? [station]).map(member => member.name);
  const { source, company } = station.count === 1 ? stationCompanyPrice(station, pricing) : {};
  const rows = source ? company?.rows.filter(row => row.price !== '—') : undefined;
  const interactive = !!rows || (station.count > 1 && hasStationPrices(station, pricing));
  const status = rows && source ? `${source.label} · ₱/L`
    : interactive ? 'View station prices' : stationPricesUnavailable;
  return { station, names, rows, interactive, status };
}

export type StationCard = ReturnType<typeof stationCard>;

export function stationPriceLookup(prices: readonly CompanyPrice[]) {
  const companies = new Map<string, { name: string; grades: Map<string, CompanyPrice> }>();
  for (const price of prices) {
    if (!companyFuelGrades.some(grade => grade.value === price.fuelGrade)) continue;
    const key = companyKey(price.oilCompany);
    if (!key) continue;
    const company = companies.get(key) ?? { name: price.oilCompany, grades: new Map() };
    const previous = company.grades.get(price.fuelGrade);
    company.grades.set(price.fuelGrade, previous ? {
      ...price, minPricePerLiter: Math.min(previous.minPricePerLiter, price.minPricePerLiter),
      maxPricePerLiter: Math.max(previous.maxPricePerLiter, price.maxPricePerLiter),
    } : price);
    companies.set(key, company);
  }

  const match = (stationName: string) => {
    const exact = companies.get(companyKey(stationName));
    const words: string[] = stationName.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().match(/[A-Z0-9]+/g) ?? [];
    if (!exact && words.includes('GASUL')) return undefined;
    const matches = new Set<typeof exact>();
    if (!exact) {
      // Match complete words within branch names, including brands written with or without spaces.
      for (let start = 0; start < words.length; start++) {
        let key = '';
        for (let end = start; end < words.length; end++) {
          key += words[end];
          const company = companies.get(key);
          if (company) matches.add(company);
        }
      }
    }
    const company = exact ?? (matches.size === 1 ? matches.values().next().value : undefined);
    if (!company) return undefined;
    return { name: company.name, rows: companyFuelGrades.map(grade => {
      const range = company.grades.get(grade.value);
      return { label: grade.label, fuel: grade.value === 'DIESEL' ? 'diesel' as const : 'gasoline' as const, price: range ? companyPriceLabel(range) : '—', range };
    }) };
  };
  const matchesByName = new Map<string, ReturnType<typeof match>>();
  return (stationName: string) => {
    if (matchesByName.has(stationName)) return matchesByName.get(stationName);
    const result = match(stationName);
    matchesByName.set(stationName, result);
    return result;
  };
}

export function stationHasCard({ count }: StationMarker) {
  return count > 0 && count <= 3;
}

export function nearestStationsByCompany(stations: readonly StationMarker[], prices: readonly CompanyPrice[],
  [lng, lat]: Point) {
  const lookup = stationPriceLookup(prices);
  const nearest = new Map<string, { station: StationMarker; distance: number }>();
  const longitudeScale = Math.cos(lat * Math.PI / 180);
  for (const station of stations) {
    const company = lookup(station.name);
    if (!company) continue;
    const key = companyKey(company.name);
    const distance = ((station.lng - lng) * longitudeScale) ** 2 + (station.lat - lat) ** 2;
    const previous = nearest.get(key);
    if (!previous || distance < previous.distance) nearest.set(key, { station, distance });
  }
  return nearest;
}
