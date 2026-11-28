import { companyFuelGrades, companyPriceLabel } from '@/fuel/company-prices';
import { companyKey } from '@/fuel/weekly-adjustment-estimate';
import type { StationMarker } from './stations';
import type { CompanyPrice } from './types';

export type StationPriceSource = {
  cityId: string;
  prices: readonly CompanyPrice[];
  label: 'City estimate' | 'DOE city range';
};
export type StationPricing = {
  source?: StationPriceSource;
  lookup: ReturnType<typeof stationPriceLookup>;
  open(station: StationMarker): void;
};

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
    const company = exact ?? (matches.size === 1 ? matches.values().next().value : undefined);
    if (!company) return undefined;
    return { name: company.name, rows: companyFuelGrades.map(grade => {
      const range = company.grades.get(grade.value);
      return { label: grade.shortLabel, price: range ? companyPriceLabel(range) : '—' };
    }) };
  };
}

export const stationPriceZoom = 15;
