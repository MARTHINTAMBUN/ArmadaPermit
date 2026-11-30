import type { Permit } from '../types';

export function permitActivity(permits: readonly Pick<Permit, 'createdAt'>[], now = new Date()): { label: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const permit of permits) {
    const key = new Date(permit.createdAt).toDateString();
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setDate(date.getDate() - (6 - index));
    return { label: date.toLocaleDateString('id-ID', { weekday: 'short' }), total: totals.get(date.toDateString()) ?? 0 };
  });
}

export interface ActivityDay { label: string; total: number }
export interface ActivityShare extends ActivityDay { share: number; display: string }
export function permitActivityShares(days: readonly ActivityDay[]): { days: ActivityShare[]; total: number; rounded: boolean } {
  const total = days.reduce((sum, day) => sum + day.total, 0);
  const shares = days.map(day => {
    const share = total ? Math.round(day.total / total * 1000) / 10 : 0;
    return { ...day, share, display: share.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
  });
  const roundedSum = Math.round(shares.reduce((sum, day) => sum + day.share, 0) * 10) / 10;
  return { days: shares, total, rounded: total > 0 && roundedSum !== 100 };
}
