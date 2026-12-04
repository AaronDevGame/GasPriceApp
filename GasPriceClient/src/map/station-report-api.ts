import { authClient } from '@/auth/session';
import { ApiError, send } from '@/auth/http';

export const fuelGrades = [
  { fuelGrade: 'gasoline_91', label: 'Gasoline 91', fuel: 'gasoline' },
  { fuelGrade: 'gasoline_95', label: 'Gasoline 95', fuel: 'gasoline95' },
  { fuelGrade: 'diesel', label: 'Diesel', fuel: 'diesel' },
] as const;

export type ReportPrice = { fuelGrade: typeof fuelGrades[number]['fuelGrade']; pricePerLiter: number };
export type PublishedStationPrice = ReportPrice & {
  stationId: string;
  observedAt: string;
  source: 'admin' | 'community';
};

const reports = '/fuel-prices/reports';

export function readStationPhoto(image: FormData) {
  return authClient.request<{ evidenceId: string; suggestedPrices: ReportPrice[] }>(reports + '/ocr', {
    method: 'POST', body: image,
  });
}

export function submitStationReport(input: {
  stationId: string;
  observedAt: string;
  prices: ReportPrice[];
  evidenceId?: string;
  submissionId: string;
}) {
  return authClient.request<{ reportId: string; status: 'pending_review' }>(reports, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function currentStationReports(stationIds: string[]) {
  const query = new URLSearchParams();
  for (const id of stationIds) query.append('stationId', id);
  return send<PublishedStationPrice[]>(reports + '/current?' + query.toString());
}

export function stationReportError(error: unknown, photo = false) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Restore your guest session and try again.';
    if (error.status === 429) return 'Please wait a moment and try again.';
    if (error.code === 'invalid_price_evidence' || error.code === 'price_evidence_already_used') {
      return 'This photo can no longer be attached. Choose another photo or enter the prices manually.';
    }
    if (error.status === 400 && photo) return 'Choose a JPEG, PNG, or WebP image under 8 MB.';
    if (error.status === 400) return 'Check the fuel prices and observation time, then try again.';
  }
  return photo ? 'Could not read the photo. Try another photo or enter the prices manually.'
    : 'Could not confirm submission. Try again from this form.';
}
