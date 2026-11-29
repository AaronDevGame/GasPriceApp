import type { DoeFuelPriceFeed, FuelAdjustmentWeek } from './api';
import type { NewsChange, NewsItem } from '@/news/api';
import type { CityPrices } from '@/map/types';

type Fuel = NewsChange['fuel'];
type Amounts = Partial<Record<Fuel, number>>;

export function companyKey(name: string) {
  return name.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function latestConfirmedAdjustment(items: NewsItem[], now: number) {
  let latest: { date: string; article: NewsItem['article'] } | undefined;
  for (const item of items) {
    const { article } = item;
    const date = article.effectiveDatePhilippines;
    // Keep the first match for a given effective date from the newest-first news feed.
    if (date && (!latest || date > latest.date) && !item.supersededById && Date.parse(item.publishedAtUtc) <= now &&
      article.category === 'adjustment' && article.status === 'confirmed' &&
      Date.parse(article.effectiveAtUtc ?? `${date}T06:00:00+08:00`) <= now) latest = { date, article };
  }
  if (!latest) return null;

  const nationwide: Amounts = {};
  const companies = new Map<string, { name: string; amounts: Amounts }>();
  for (const change of latest.article.adjustments) {
    if (change.status !== 'confirmed' || change.minChangePerLiter !== change.maxChangePerLiter) continue;
    if (!change.oilCompany) {
      nationwide[change.fuel] = change.minChangePerLiter;
      continue;
    }
    const key = companyKey(change.oilCompany);
    const company = companies.get(key) ?? { name: change.oilCompany, amounts: {} };
    company.amounts[change.fuel] = change.minChangePerLiter;
    companies.set(key, company);
  }
  if (!companies.size && !Object.keys(nationwide).length) return null;
  return { date: latest.date, nationwide, companies };
}

export function estimatedAdjustmentWeek(officialWeeks: FuelAdjustmentWeek[], items: NewsItem[], now: number) {
  const confirmed = latestConfirmedAdjustment(items, now);
  if (!confirmed) return null;
  const weekStart = confirmed.date;
  const weekEnd = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (officialWeeks.some(week => week.weekStart <= weekEnd && week.weekEnd >= weekStart)) return null;

  const previousWeek = officialWeeks.find(week => week.weekEnd < weekStart);
  const companies = new Map<string, { name: string; amounts: Amounts }>();
  for (const row of previousWeek?.adjustments ?? []) {
    const key = companyKey(row.oilCompany);
    const company = companies.get(key) ?? { name: row.oilCompany, amounts: {} };
    if (row.gasolineChangePerLiter != null) company.amounts.gasoline = confirmed.nationwide.gasoline;
    if (row.dieselChangePerLiter != null) company.amounts.diesel = confirmed.nationwide.diesel;
    if (row.keroseneChangePerLiter != null) company.amounts.kerosene = confirmed.nationwide.kerosene;
    companies.set(key, company);
  }
  for (const [key, { name, amounts }] of confirmed.companies) {
    const previous = companies.get(key);
    companies.set(key, { name: previous?.name ?? name, amounts: { ...previous?.amounts, ...amounts } });
  }
  const cards = new Map<string | null, Amounts>(
    [...companies.values()].map(({ name, amounts }) => [name, amounts]));
  if (!previousWeek?.adjustments.length && Object.keys(confirmed.nationwide).length) {
    cards.set(null, confirmed.nationwide);
  }
  return { weekStart, weekEnd, cards };
}

function priceFuel(grade: string) {
  if (grade === 'DIESEL') return 'diesel';
  if (grade === 'RON 91' || grade === 'RON 95') return 'gasoline';
}

export function mapCompanyChange(
  adjustments: CityPrices['adjustments'], company: string, grade: string,
) {
  const fuel = priceFuel(grade);
  const key = companyKey(company);
  const changes = adjustments?.filter(change => change.fuel === fuel &&
    change.oilCompany !== null && companyKey(change.oilCompany) === key);
  if (!changes?.length) return undefined;
  const byDate = new Map(changes.map(change => [change.effectiveDate, change.changePerLiter]));
  return [...byDate.values()].reduce((cents, amount) => cents + Math.round(amount * 100), 0) / 100;
}

export function estimateCompanyPrices(
  report: DoeFuelPriceFeed | null | undefined, confirmed: ReturnType<typeof latestConfirmedAdjustment>, now: number,
) {
  if (!report?.city || report.scope === 'province' || !report.weekEnd || !confirmed) return null;
  const baseline = Date.parse(`${report.weekEnd}T00:00:00+08:00`);
  const adjustedDate = Date.parse(`${confirmed.date}T00:00:00+08:00`);
  // The client fallback covers the next week only. Longer gaps require the map's full adjustment history.
  if (adjustedDate - baseline !== 86_400_000 || now >= adjustedDate + 7 * 86_400_000 + 6 * 3_600_000) return null;

  const prices = [];
  for (const row of report.prices) {
    const fuel = priceFuel(row.fuelGrade);
    if (!fuel) continue;
    const changePerLiter = confirmed.companies.get(companyKey(row.oilCompany))?.amounts[fuel] ?? confirmed.nationwide[fuel];
    if (changePerLiter === undefined) return null;
    const cents = Math.round(changePerLiter * 100);
    const minPricePerLiter = (Math.round(row.minPricePerLiter * 100) + cents) / 100;
    const maxPricePerLiter = (Math.round(row.maxPricePerLiter * 100) + cents) / 100;
    if (!Number.isFinite(minPricePerLiter) || !Number.isFinite(maxPricePerLiter) ||
      minPricePerLiter <= 0 || maxPricePerLiter < minPricePerLiter) return null;
    prices.push({
      ...row, minPricePerLiter, maxPricePerLiter, changePerLiter,
      previousPrice: {
        minPricePerLiter: row.minPricePerLiter, maxPricePerLiter: row.maxPricePerLiter, changePerLiter,
      },
    });
  }
  return prices.length ? { prices, asOf: confirmed.date } : null;
}
