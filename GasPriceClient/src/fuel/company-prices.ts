import type { CompanyPrice } from '@/map/types';

export const companyFuelGrades = [
  { value: 'DIESEL', label: 'Diesel', shortLabel: 'Diesel' },
  { value: 'RON 91', label: 'Gasoline 91', shortLabel: 'RON 91' },
  { value: 'RON 95', label: 'Gasoline 95', shortLabel: 'RON 95' },
] as const;

export function companyPriceLabel({ minPricePerLiter, maxPricePerLiter }: Pick<CompanyPrice, 'minPricePerLiter' | 'maxPricePerLiter'>) {
  const low = minPricePerLiter.toFixed(2);
  return minPricePerLiter === maxPricePerLiter ? low : `${low}–${maxPricePerLiter.toFixed(2)}`;
}
