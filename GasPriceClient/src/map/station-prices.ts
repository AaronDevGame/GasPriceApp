import { companyFuelGrades, companyPriceLabel } from '@/fuel/company-prices';
import { companyKey } from '@/fuel/weekly-adjustment-estimate';
import type { StationMarker } from './stations';
import type { CompanyPrice, Point } from './types';

export type StationPriceSource = {
  cityId: string;
  prices: readonly CompanyPrice[];
  label: 'City estimate' | 'DOE city range';
};
export type StationPricing = {
  source?: StationPriceSource;
  selection?: StationMarker | null;
  lookup: ReturnType<typeof stationPriceLookup>;
  open(station: StationMarker): void;
};

export const stationPricesUnavailable = 'Prices unavailable';

export function hasStationPrices(station: StationMarker, pricing: StationPricing) {
  return !!pricing.source && (station.members ?? [station]).some(member => !!pricing.lookup(member.name));
}

export function stationCard(station: StationMarker, pricing: StationPricing) {
  const names = (station.members ?? [station]).map(member => member.name);
  const { source } = pricing;
  const rows = station.count === 1 && source ? pricing.lookup(station.name)?.rows : undefined;
  const interactive = !!rows || (station.count > 1 && hasStationPrices(station, pricing));
  const status = rows && source ? `${source.label} · ₱/L`
    : interactive ? 'View station prices' : stationPricesUnavailable;
  return { station, names, rows, interactive, status, width: 140, height: 24 + names.length * 14 + (rows?.length ?? 0) * 14 };
}

export type StationCard = ReturnType<typeof stationCard>;

export function stationCompanyLookup<T>(companies: ReadonlyMap<string, T>) {
  return (stationName: string) => {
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
    return exact ?? (matches.size === 1 ? matches.values().next().value : undefined);
  };
}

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

  const matchCompany = stationCompanyLookup(companies);
  const match = (stationName: string) => {
    const company = matchCompany(stationName);
    if (!company) return undefined;
    return { name: company.name, rows: companyFuelGrades.map(grade => {
      const range = company.grades.get(grade.value);
      return { label: grade.shortLabel, fuel: grade.value === 'DIESEL' ? 'diesel' as const : 'gasoline' as const, price: range ? companyPriceLabel(range) : '—' };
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
