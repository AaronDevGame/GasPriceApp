import type { FuelAdjustmentWeek } from './api';
import type { NewsChange, NewsItem } from '@/news/api';

export function estimatedAdjustmentWeek(officialWeeks: FuelAdjustmentWeek[], items: NewsItem[], now: number) {
  const today = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let latest: { weekStart: string; article: NewsItem['article'] } | undefined;
  for (const item of items) {
    const { article } = item;
    const date = article.effectiveDatePhilippines;
    // For the same effective date, keep the first match from the newest-first news feed.
    if (date && (!latest || date > latest.weekStart) && !item.supersededById && Date.parse(item.publishedAtUtc) <= now &&
      article.category === 'adjustment' && article.status === 'confirmed' &&
      Date.parse(article.effectiveAtUtc ?? `${date}T06:00:00+08:00`) <= now &&
      article.adjustments.some(change => change.status === 'confirmed')) latest = { weekStart: date, article };
  }
  if (!latest) return null;
  const { weekStart, article } = latest;
  if (officialWeeks.some(week => week.weekStart <= today && week.weekEnd >= weekStart)) return null;

  const cards = new Map<string | null, Partial<Record<NewsChange['fuel'], number>>>();
  for (const change of article.adjustments) {
    if (change.status !== 'confirmed') continue;
    const amounts = cards.get(change.oilCompany) ?? {};
    amounts[change.fuel] = change.minChangePerLiter;
    cards.set(change.oilCompany, amounts);
  }
  return { weekStart, weekEnd: today, cards, sourceUrl: article.sources[0]?.url };
}
