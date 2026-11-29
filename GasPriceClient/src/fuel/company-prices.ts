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

type PriceBounds = Pick<CompanyPrice, 'minPricePerLiter' | 'maxPricePerLiter'>;

export function describeDoePriceChange(current: PriceBounds, previous: PriceBounds) {
  const low = Math.round(current.minPricePerLiter * 100) - Math.round(previous.minPricePerLiter * 100);
  const high = Math.round(current.maxPricePerLiter * 100) - Math.round(previous.maxPricePerLiter * 100);
  const amount = (cents: number) => (Math.abs(cents) / 100).toFixed(2);
  const arrow = (cents: number) => cents < 0 ? '↓' : '↑';
  const direction = (cents: number) => cents < 0 ? 'decreased' : 'increased';
  const themeColor = Math.max(low, high) <= 0 && Math.min(low, high) < 0 ? 'advicePositive'
    : Math.min(low, high) >= 0 && Math.max(low, high) > 0 ? 'priceIncrease' : 'textSecondary';

  if (low === 0 && high === 0) return { label: 'No change', description: 'no change', themeColor } as const;
  if (Math.sign(low) === Math.sign(high)) {
    const first = amount(Math.min(Math.abs(low), Math.abs(high)));
    const last = amount(Math.max(Math.abs(low), Math.abs(high)));
    return {
      label: `${arrow(low)} ₱${first}${low === high ? '' : `–${last}`}`,
      description: `${direction(low)} by ${first}${low === high ? '' : ` to ${last}`} pesos per liter`,
      themeColor,
    } as const;
  }

  const endpoint = (cents: number) => cents ? `${arrow(cents)} ₱${amount(cents)}` : 'unchanged';
  const spoken = (cents: number) => cents ? `${direction(cents)} by ${amount(cents)} pesos per liter` : 'unchanged';
  return {
    label: `Low ${endpoint(low)}\nHigh ${endpoint(high)}`,
    description: `low ${spoken(low)}, high ${spoken(high)}`,
    themeColor,
  } as const;
}
