import { ApiError, send } from '@/auth/http';
import { companyKey } from './weekly-adjustment-estimate';
import type { FuelAdjustment, FuelAdjustmentWeek } from './api';

export type AdviceFuel = 'gasoline' | 'diesel' | 'kerosene';
export type AdviceStatus = 'gas_now' | 'wait' | 'neutral' | 'unknown';
export type AdviceEvidence = {
  confirmationStatus: 'confirmed' | 'forecast'; effectiveDatePhilippines: string;
  effectiveAtUtc: string | null; minChangePerLiter: number; maxChangePerLiter: number;
  oilCompany: string | null; newsId: string | null; adjustmentId: number | null;
  sourceUrls: string[]; validUntilUtc: string; isEffectiveTimeDefaulted?: boolean;
};
export type FuelAdvice = {
  fuelType: AdviceFuel; oilCompany: string | null; status: AdviceStatus; reason: string;
  message: string; evaluatedAtUtc: string; validUntilUtc: string | null;
  evidence: AdviceEvidence[]; forecast: AdviceEvidence | null;
  currentAdjustments?: AdviceEvidence[];
};

export async function getFuelAdvice(fuelType: AdviceFuel, oilCompany: string | null) {
  const params = new URLSearchParams({ fuelType });
  if (oilCompany) params.set('oilCompany', oilCompany);
  const advice = await send<FuelAdvice>(`/fuel-advice?${params}`);
  if (!advice || advice.fuelType !== fuelType || advice.oilCompany !== oilCompany ||
      !['gas_now', 'wait', 'neutral', 'unknown'].includes(advice.status) || typeof advice.message !== 'string' ||
      !Array.isArray(advice.evidence) || !Number.isFinite(Date.parse(advice.evaluatedAtUtc)) ||
      (advice.validUntilUtc !== null && !Number.isFinite(Date.parse(advice.validUntilUtc))))
    throw new ApiError(200, 'invalid_api_response');
  return advice;
}

export function forecastLabel(forecast: AdviceEvidence | null) {
  if (forecast && forecast.maxChangePerLiter < 0) return 'Price drop not yet confirmed';
  if (forecast && forecast.minChangePerLiter > 0) return 'Price increase not yet confirmed';
  return 'Price change not yet confirmed';
}

export function adviceHeadline(advice: FuelAdvice | null, loading: boolean, error: boolean) {
  if (!advice) return loading ? 'Checking fuel advice…' : error ? 'Advice temporarily unavailable' : 'No current advice available';
  switch (advice.status) {
    case 'gas_now': return advice.reason === 'increase_upcoming' ? 'Refuel before the increase' : 'Good time to refuel';
    case 'wait': return 'Wait for the rollback';
    case 'neutral': return 'No clear advantage to filling up now';
    default: return advice.reason === 'forecast_only' ? forecastLabel(advice.forecast) : 'No clear recommendation yet';
  }
}

export function adviceExpiresAt(advice: FuelAdvice) {
  const evaluated = Date.parse(advice.evaluatedAtUtc);
  const evidence = [...advice.evidence, ...(advice.forecast ? [advice.forecast] : []), ...(advice.currentAdjustments ?? [])];
  const deadlines = [Date.parse(advice.validUntilUtc ?? ''), ...evidence.flatMap(item => {
    const effective = Date.parse(item.effectiveAtUtc ?? '');
    return [Date.parse(item.validUntilUtc), ...(effective > evaluated ? [effective] : [])];
  })].filter(Number.isFinite);
  return Math.min(Infinity, ...deadlines);
}

export function adviceIsCurrent(advice: FuelAdvice, now: number) {
  return adviceExpiresAt(advice) > now;
}

function fuelUpdateStatus(reason: string | undefined, date?: string) {
  switch (reason) {
    case 'rollback_upcoming':
    case 'increase_upcoming': return date ? `Effective ${date}` : 'No confirmed update';
    case 'rollback_effective': return date ? `Rollback since ${date}` : 'No confirmed update';
    case 'increase_effective': return date ? `Increase since ${date}` : 'No confirmed update';
    case 'no_price_change': return 'No price change';
    case 'forecast_only': return date ? `Unconfirmed · Expected ${date}` : 'Unconfirmed';
    case 'conflicting_adjustments': return 'Sources disagree';
    default: return 'No confirmed update';
  }
}

// Keep price direction independent from the recommendation to buy or wait.
export function adviceSummary(advice: FuelAdvice | null, loading: boolean, error: boolean) {
  const action = !advice ? (loading ? 'Checking…' : error ? 'Temporarily unavailable' : 'No confirmed update')
    : advice.status === 'gas_now' ? 'Gas up now'
    : advice.status === 'wait' ? 'Wait if you can'
    : advice.reason === 'conflicting_adjustments' ? 'Check sources'
    : advice.reason === 'forecast_only' ? forecastLabel(advice.forecast)
    : advice.reason === 'no_price_change' ? 'No price change' : 'No clear advantage';
  const confirmed = advice?.reason !== 'conflicting_adjustments' && advice?.evidence.length
    && advice.evidence.every(e => e.confirmationStatus === 'confirmed'
      && e.minChangePerLiter === advice.evidence[0].minChangePerLiter
      && e.maxChangePerLiter === advice.evidence[0].maxChangePerLiter
      && e.effectiveAtUtc === advice.evidence[0].effectiveAtUtc);
  const evidence = confirmed ? advice.evidence[0] : advice?.evidence.length ? null : advice?.forecast;
  if (!evidence || !Number.isFinite(evidence.minChangePerLiter) || !Number.isFinite(evidence.maxChangePerLiter))
    return { action, direction: 'none', amount: '—', timing: advice?.reason === 'conflicting_adjustments'
      ? 'Sources disagree' : '', updateStatus: fuelUpdateStatus(advice?.reason) };
  const min = evidence.minChangePerLiter, max = evidence.maxChangePerLiter;
  const direction = max < 0 ? 'down' : min > 0 ? 'up' : min === 0 && max === 0 ? 'flat' : 'mixed';
  const amount = min === max ? `₱${Math.abs(min).toFixed(2)}/L`
    : direction === 'mixed' ? `${min > 0 ? '+' : ''}${min.toFixed(2)} to ${max > 0 ? '+' : ''}${max.toFixed(2)} ₱/L`
    : `₱${Math.min(Math.abs(min), Math.abs(max)).toFixed(2)}–${Math.max(Math.abs(min), Math.abs(max)).toFixed(2)}/L`;
  const date = new Date(evidence.effectiveAtUtc ?? `${evidence.effectiveDatePhilippines}T12:00:00+08:00`);
  const when = date.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
  return { action, direction, amount, timing: `${confirmed ? 'Effective' : 'Estimated effective'} ${when}`,
    updateStatus: fuelUpdateStatus(advice?.reason, Number.isFinite(date.getTime()) ? when : undefined) };
}

export function adviceCurrentDecrease(advice: FuelAdvice) {
  if (advice.status !== 'gas_now' || advice.reason !== 'rollback_effective' ||
      !advice.evidence.length || advice.evidence[0].minChangePerLiter >= 0) return null;
  const impact = adviceImpact(advice);
  return impact ? `↓ ₱${impact.amount.toFixed(2)}/L decrease now in effect` : null;
}

function decreaseAmount(min: number, max: number) {
  const low = Math.abs(max).toFixed(2);
  return min === max ? `₱${low}/L` : `₱${low}–₱${Math.abs(min).toFixed(2)}/L`;
}

export function companyRollbacks(advice: FuelAdvice | null) {
  if (!advice) return [];
  const now = Date.parse(advice.evaluatedAtUtc);
  const current = advice.currentAdjustments?.length ? advice.currentAdjustments
    : advice.reason === 'rollback_effective' ? advice.evidence : [];
  const rows = current.length ? current : advice.reason === 'rollback_upcoming' ? advice.evidence : [];
  const companies = new Map<string, AdviceEvidence[]>();
  for (const row of rows) {
    if (!row.oilCompany || row.confirmationStatus !== 'confirmed' ||
      !(Date.parse(row.validUntilUtc) > now)) continue;
    const key = companyKey(row.oilCompany);
    if (!key) continue;
    const reports = companies.get(key) ?? [];
    reports.push(row);
    companies.set(key, reports);
  }
  return Array.from(companies.values()).flatMap(reports => {
    const row = reports[0];
    const { oilCompany, minChangePerLiter: min, maxChangePerLiter: max } = row;
    if (!oilCompany || !Number.isFinite(min) || !Number.isFinite(max) || min > max || max >= 0 ||
      reports.some(report => report.minChangePerLiter !== min || report.maxChangePerLiter !== max ||
        report.effectiveDatePhilippines !== row.effectiveDatePhilippines)) return [];
    return [{ company: oilCompany, amount: decreaseAmount(min, max),
      date: row.effectiveDatePhilippines, effective: current.length > 0 }];
  });
}

export function previousCompanyRollbacks(weeks: FuelAdjustmentWeek[], fuel: AdviceFuel, advice: FuelAdvice,
  brandKey: (name: string) => string) {
  const now = Date.parse(advice.evaluatedAtUtc);
  const latestCompanies = companyRollbacks(advice);
  const nationwideDate = ['rollback_effective', 'rollback_upcoming'].includes(advice.reason)
    ? advice.evidence.find(row => row.confirmationStatus === 'confirmed' && row.maxChangePerLiter < 0)?.effectiveDatePhilippines
    : undefined;
  const latestAnnouncement = [...latestCompanies.map(row => row.date), nationwideDate ?? ''].sort().at(-1) ?? '';
  const reports = weeks.map(week => ({
    ...week,
    rollbacks: week.adjustments.flatMap(row => {
      const amount = row[`${fuel}ChangePerLiter`];
      const effective = Date.parse(row.effectiveAtUtc ?? `${row.effectiveDatePhilippines}T06:00:00+08:00`);
      return amount !== null && Number.isFinite(amount) && amount < 0 && effective <= now ? [{ ...row, amount }] : [];
    }),
  }));
  const latestReport = reports.find(week => week.rollbacks.length);
  const latestDate = latestReport && latestReport.weekStart > latestAnnouncement
    ? latestReport.weekStart : latestAnnouncement;
  if (!latestDate) return [];
  // DOE adjustment weeks begin on Tuesday in the Philippines.
  const latestDay = new Date(`${latestDate}T00:00:00Z`);
  if (!Number.isFinite(latestDay.getTime())) return [];
  const daysSinceTuesday = (latestDay.getUTCDay() + 5) % 7;
  latestDay.setUTCDate(latestDay.getUTCDate() - daysSinceTuesday);
  const currentStart = latestDay.toISOString().slice(0, 10);
  latestDay.setUTCDate(latestDay.getUTCDate() - 7);
  const previousStart = latestDay.toISOString().slice(0, 10);
  const currentWeek = reports.find(week => week.weekStart === currentStart);
  const currentCompanies = new Set([
    ...latestCompanies.filter(row => currentStart <= row.date && row.date <= latestDate)
      .map(row => brandKey(row.company)),
    ...(currentWeek?.adjustments ?? []).flatMap(row => {
      const amount = row[`${fuel}ChangePerLiter`];
      return amount !== null && Number.isFinite(amount) && amount < 0 ? [brandKey(row.oilCompany)] : [];
    }),
  ]);
  const previous = reports.find(week => week.weekStart === previousStart);
  const seen = new Set<string>();
  return (previous?.rollbacks ?? []).filter(row => {
    const company = brandKey(row.oilCompany);
    const key = JSON.stringify([company, row.effectiveDatePhilippines, row.amount]);
    if (currentCompanies.has(company) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function summarizeWeeklyAdjustments(rows: FuelAdjustment[], fuel: AdviceFuel) {
  const reported = new Map<number, Set<string>>();
  const companies = new Set<string>();
  const withAmounts = new Set<string>();
  for (const row of rows) {
    const company = row.oilCompany.trim().toLowerCase();
    companies.add(company);
    const amount = row[`${fuel}ChangePerLiter`];
    if (amount === null) continue;
    withAmounts.add(company);
    const group = reported.get(amount) ?? new Set<string>();
    group.add(company);
    reported.set(amount, group);
  }
  const amounts = [...reported.keys()].sort((a, b) => a - b);
  const groups = amounts.length > 1 && amounts[amounts.length - 1] < 0
    ? [{ min: amounts[0], max: amounts[amounts.length - 1], count: withAmounts.size }]
    : amounts.map(amount => ({ min: amount, max: amount, count: reported.get(amount)!.size }));
  return { groups, missing: companies.size - withAmounts.size };
}

export function weeklyAdjustmentLabel(min: number, max: number) {
  if (min < 0) return `↓ ${decreaseAmount(min, max)}`;
  return min === 0 ? 'No change' : `↑ ₱${min.toFixed(2)}/L`;
}

// Company reports provide current context even when nationwide advice has only a forecast.
export function adviceCurrentDecreaseContext(advice: FuelAdvice, now = Date.now()) {
  if (advice.status !== 'unknown' || !['forecast_only', 'no_confirmed_adjustment'].includes(advice.reason) ||
      advice.evidence.length || !advice.currentAdjustments?.length) return null;
  const rows = advice.currentAdjustments;
  if (rows.some(row => row.confirmationStatus !== 'confirmed' ||
    !Number.isFinite(row.minChangePerLiter) || !Number.isFinite(row.maxChangePerLiter) ||
    row.minChangePerLiter > row.maxChangePerLiter || row.maxChangePerLiter >= 0 ||
    row.effectiveDatePhilippines !== rows[0].effectiveDatePhilippines ||
    !Number.isFinite(Date.parse(row.effectiveAtUtc ?? '')) || Date.parse(row.effectiveAtUtc!) > now ||
    !(Date.parse(row.validUntilUtc) > now) ||
    (advice.oilCompany !== null && row.oilCompany !== null && row.oilCompany.toLowerCase() !== advice.oilCompany.toLowerCase()))) return null;
  return {
    change: `↓ ${decreaseAmount(Math.min(...rows.map(row => row.minChangePerLiter)),
      Math.max(...rows.map(row => row.maxChangePerLiter)))} decrease now in effect`,
    companies: [...new Set(rows.flatMap(row => row.oilCompany ? [row.oilCompany] : []))],
    evidence: rows[0],
  };
}

// Only calculate the example from agreed confirmed amounts; forecasts stay separate.
export function adviceImpact(advice: FuelAdvice) {
  if (advice.status === 'unknown' || !advice.evidence.length) return null;
  const amount = advice.evidence[0].minChangePerLiter;
  if (!Number.isFinite(amount) || amount === 0 || advice.evidence.some(e =>
    e.confirmationStatus !== 'confirmed' || e.minChangePerLiter !== amount || e.maxChangePerLiter !== amount)) return null;
  const upcoming = advice.reason === 'rollback_upcoming' || advice.reason === 'increase_upcoming';
  return {
    amount: Math.abs(amount), total: Math.abs(amount) * 40,
    label: upcoming ? (amount < 0 ? 'Potential savings by waiting · 40 L' : 'Potential savings by filling before the increase · 40 L')
      : (amount < 0 ? 'Price reduction on a 40 L fill' : 'Price increase on a 40 L fill'),
  };
}

export function adviceTime(evidence: AdviceEvidence) {
  if (evidence.effectiveAtUtc) return new Date(evidence.effectiveAtUtc).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }) + ' PHT';
  return new Date(`${evidence.effectiveDatePhilippines}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  }) + ' · Time not provided';
}
