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

function lowestStationPrice(member: Station, pricing: StationPricing, grade: string) {
  const { source, company } = stationCompanyPrice(member, pricing);
  const minimum = source && company?.rows.find(row => row.range?.fuelGrade === grade)?.range?.minPricePerLiter;
  return minimum !== undefined && Number.isFinite(minimum) && minimum > 0 ? minimum : undefined;
}

function previewPrice(member: Station, pricing: StationPricing, grade: string) {
  const minimum = lowestStationPrice(member, pricing, grade);
  return minimum === undefined ? undefined : `₱${minimum.toFixed(2)}`;
}

export function stationPairFrontId(station: StationMarker, pricing?: StationPricing) {
  if (station.count !== 2 || station.members?.length !== 2 || !pricing) return undefined;
  const [first, second] = station.members;
  const firstPrice = lowestStationPrice(first, pricing, 'RON 91') ?? Infinity;
  const secondPrice = lowestStationPrice(second, pricing, 'RON 91') ?? Infinity;
  return secondPrice < firstPrice ? second.id : undefined;
}

const previewFuels = [
  { label: 'Gas', grade: 'RON 91', fuel: 'gasoline' },
  { label: 'Diesel', grade: 'DIESEL', fuel: 'diesel' },
] as const;

export const stationPairMinWidth = 220;

export function stationCard(station: StationMarker, pricing: StationPricing, compactPair = false) {
  const members = station.members ?? [station];
  const names = members.map(member => member.name);
  if (station.count === 2) {
    const columns = compactPair ? previewFuels.slice(0, 1) : previewFuels;
    const prices = members.map(member => columns.map(({ grade }) => previewPrice(member, pricing, grade) ?? '—'));
    const pair = { columns, prices, heading: compactPair ? 'Gas prices' : undefined };
    return { station, names, pair, interactive: true, status: compactPair ? 'View all fuel prices' : undefined,
      hasPreviewPrices: prices.some(row => row.some(price => price !== '—')) };
  }

  const rows = station.count === 1 ? previewFuels.flatMap(({ label, grade, fuel }) => {
    const price = previewPrice(station, pricing, grade);
    return price ? [{ label, price, fuel }] : [];
  }) : [];
  const hasPreviewPrices = rows.length > 0;
  const interactive = station.count > 1 || hasPreviewPrices || hasStationPrices(station, pricing);
  const status = hasPreviewPrices ? undefined : interactive ? 'View prices' : stationPricesUnavailable;
  return { station, names, rows, interactive, status, hasPreviewPrices };
}

export type StationCard = ReturnType<typeof stationCard>;

export function stationCardContentKey(card: StationCard) {
  return JSON.stringify([card.names, card.status, card.rows, card.pair, card.interactive]);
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
