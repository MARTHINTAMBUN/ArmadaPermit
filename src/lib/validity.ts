import type { Permit } from '../types';

export type PermitValidityState = 'not-issued' | 'unknown' | 'active' | 'expiring' | 'expired' | 'revoked';

export interface PermitValidityInput {
  status: Permit['status'];
  issuedAt?: string;
  revokedAt?: string;
}

export interface PermitValidityResult {
  state: PermitValidityState;
  /** Inclusive end of the final local calendar day, serialized as ISO. */
  validUntil: string | null;
  /** Local calendar-day difference, negative after expiry; null when not applicable. */
  daysRemaining: number | null;
  label: string;
}

const LABELS: Record<PermitValidityState, string> = {
  'not-issued': 'Belum terbit',
  unknown: 'Masa berlaku tidak diketahui',
  active: 'Aktif',
  expiring: 'Segera berakhir',
  expired: 'Kedaluwarsa',
  revoked: 'Dicabut',
};

function parseIssuedAt(value?: string): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const lastDay = new Date(0);
  lastDay.setUTCFullYear(year, month, 0);
  if (month < 1 || month > 12 || day < 1 || day > lastDay.getUTCDate()) return null;

  // A date-only value names a local day, not midnight UTC on the preceding local day.
  const date = match[4] === undefined ? new Date(0) : new Date(value);
  if (match[4] === undefined) {
    date.setFullYear(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
  }
  return Number.isFinite(date.getTime()) ? date : null;
}

function calendarDay(date: Date): number {
  const day = new Date(0);
  day.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  day.setUTCHours(0, 0, 0, 0);
  return day.getTime() / 86_400_000;
}

/** Demo policy: one calendar month from issuance, clipped to the next month's final day. */
export function permitValidity(permit: PermitValidityInput, now = new Date()): PermitValidityResult {
  const result = (state: PermitValidityState, validUntil: string | null = null, daysRemaining: number | null = null): PermitValidityResult => ({
    state, validUntil, daysRemaining, label: LABELS[state],
  });
  const revoked = Boolean(permit.revokedAt);
  if (permit.status !== 'issued') return result(revoked ? 'revoked' : 'not-issued');

  const issuedAt = parseIssuedAt(permit.issuedAt);
  if (!issuedAt) return result(revoked ? 'revoked' : 'unknown');

  const expiry = new Date(issuedAt);
  const issueDay = issuedAt.getDate();
  expiry.setDate(1);
  expiry.setMonth(expiry.getMonth() + 2, 0);
  expiry.setDate(Math.min(issueDay, expiry.getDate()));
  expiry.setHours(23, 59, 59, 999);
  const validUntil = expiry.toISOString();
  if (revoked) return result('revoked', validUntil);
  if (!Number.isFinite(now.getTime())) return result('unknown', validUntil);

  // Ordinal local dates avoid 23/25-hour days changing the seven-day warning boundary.
  const daysRemaining = calendarDay(expiry) - calendarDay(now);
  return result(daysRemaining < 0 ? 'expired' : daysRemaining <= 7 ? 'expiring' : 'active', validUntil, daysRemaining);
}
