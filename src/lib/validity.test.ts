import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { permitValidity } from './validity';

function localDate(year: number, month: number, day: number, hour = 12, minute = 0, second = 0, millisecond = 0): Date {
  return new Date(year, month - 1, day, hour, minute, second, millisecond);
}

function issuedAt(date: Date) {
  return { status: 'issued' as const, issuedAt: date.toISOString() };
}

test('January 31 clips to February 28 in a non-leap year', () => {
  const result = permitValidity(issuedAt(localDate(2025, 1, 31)), localDate(2025, 2, 1));
  assert.equal(result.validUntil, localDate(2025, 2, 28, 23, 59, 59, 999).toISOString());
  assert.equal(result.daysRemaining, 27);
  assert.equal(result.state, 'active');
});

test('January 31 clips to February 29 in a leap year', () => {
  const result = permitValidity(issuedAt(localDate(2024, 1, 31)), localDate(2024, 2, 1));
  assert.equal(result.validUntil, localDate(2024, 2, 29, 23, 59, 59, 999).toISOString());
  assert.equal(result.daysRemaining, 28);
});

test('leap day issuance expires March 29, not thirty days later', () => {
  const result = permitValidity(issuedAt(localDate(2024, 2, 29)), localDate(2024, 3, 1));
  assert.equal(result.validUntil, localDate(2024, 3, 29, 23, 59, 59, 999).toISOString());
});

test('a thirty-one-day month clips to the next thirty-day month', () => {
  const result = permitValidity(issuedAt(localDate(2025, 8, 31)), localDate(2025, 9, 1));
  assert.equal(result.validUntil, localDate(2025, 9, 30, 23, 59, 59, 999).toISOString());
});

test('December issuance crosses into the following year', () => {
  const result = permitValidity(issuedAt(localDate(2025, 12, 31)), localDate(2026, 1, 1));
  assert.equal(result.validUntil, localDate(2026, 1, 31, 23, 59, 59, 999).toISOString());
});

test('eight remaining calendar days is active', () => {
  const result = permitValidity(issuedAt(localDate(2025, 1, 15)), localDate(2025, 2, 7, 23, 59));
  assert.equal(result.daysRemaining, 8);
  assert.equal(result.state, 'active');
});

test('the seven-day warning starts at local midnight', () => {
  const result = permitValidity(issuedAt(localDate(2025, 1, 15)), localDate(2025, 2, 8, 0));
  assert.equal(result.daysRemaining, 7);
  assert.equal(result.state, 'expiring');
});

test('the entire final calendar day is included even after issuance time', () => {
  const permit = issuedAt(localDate(2025, 1, 15, 8));
  for (const now of [localDate(2025, 2, 15, 0), localDate(2025, 2, 15, 23, 59, 59, 999)]) {
    const result = permitValidity(permit, now);
    assert.equal(result.daysRemaining, 0);
    assert.equal(result.state, 'expiring');
  }
});

test('expiry begins at the next local midnight', () => {
  const result = permitValidity(issuedAt(localDate(2025, 1, 15)), localDate(2025, 2, 16, 0));
  assert.equal(result.state, 'expired');
  assert.equal(result.daysRemaining, -1);
});

test('calendar-day counts do not depend on time of day across a DST-season month', () => {
  const permit = issuedAt(localDate(2024, 3, 1));
  const morning = permitValidity(permit, localDate(2024, 3, 25, 0));
  const evening = permitValidity(permit, localDate(2024, 3, 25, 23, 59));
  assert.equal(morning.daysRemaining, 7);
  assert.equal(evening.daysRemaining, 7);
  assert.equal(morning.state, 'expiring');
  assert.equal(evening.state, 'expiring');
});

test('date-only issuance is interpreted as a local calendar date', () => {
  const result = permitValidity({ status: 'issued', issuedAt: '2024-01-31' }, localDate(2024, 2, 1));
  assert.equal(result.validUntil, localDate(2024, 2, 29, 23, 59, 59, 999).toISOString());
});

test('missing or invalid issuance produces unknown validity without a deadline', () => {
  for (const date of [undefined, '', 'not-a-date', '2025-02-30', '2025-02-29T12:00:00Z', '2025-13-01', '2025-01-00', '2025-01-01T24:00:00Z']) {
    const result = permitValidity({ status: 'issued', issuedAt: date }, localDate(2025, 2, 1));
    assert.equal(result.state, 'unknown', String(date));
    assert.equal(result.validUntil, null, String(date));
    assert.equal(result.daysRemaining, null, String(date));
  }
});

test('non-issued workflow states do not derive validity from a stale issuance date', () => {
  for (const status of ['draft', 'submitted', 'safety_review', 'revision', 'rejected'] as const) {
    const result = permitValidity({ status, issuedAt: localDate(2025, 1, 1).toISOString() }, localDate(2025, 1, 2));
    assert.equal(result.state, 'not-issued', status);
    assert.equal(result.validUntil, null);
    assert.equal(result.daysRemaining, null);
  }
});

test('revocation overrides active, expiring, and expired calculations', () => {
  const permit = { ...issuedAt(localDate(2025, 1, 15)), revokedAt: localDate(2025, 1, 16).toISOString() };
  for (const now of [localDate(2025, 1, 17), localDate(2025, 2, 15), localDate(2025, 2, 16)]) {
    const result = permitValidity(permit, now);
    assert.equal(result.state, 'revoked');
    assert.equal(result.label, 'Dicabut');
    assert.equal(result.validUntil, localDate(2025, 2, 15, 23, 59, 59, 999).toISOString());
    assert.equal(result.daysRemaining, null);
  }
});

test('revocation is still visible when issuance is missing or malformed', () => {
  for (const date of [undefined, 'invalid']) {
    const result = permitValidity({ status: 'issued', issuedAt: date, revokedAt: '2025-01-16T12:00:00Z' }, localDate(2025, 1, 17));
    assert.equal(result.state, 'revoked');
    assert.equal(result.validUntil, null);
    assert.equal(result.daysRemaining, null);
  }
});

test('an invalid clock does not claim active validity and cannot override revocation', () => {
  const permit = issuedAt(localDate(2025, 1, 15));
  assert.equal(permitValidity(permit, new Date('invalid')).state, 'unknown');
  assert.equal(permitValidity({ ...permit, revokedAt: '2025-01-16T12:00:00Z' }, new Date('invalid')).state, 'revoked');
});

test('derivation does not mutate its inputs', () => {
  const permit = Object.freeze(issuedAt(localDate(2025, 1, 31)));
  const now = localDate(2025, 2, 1);
  const originalTime = now.getTime();
  const originalIssuance = permit.issuedAt;
  permitValidity(permit, now);
  assert.equal(now.getTime(), originalTime);
  assert.equal(permit.issuedAt, originalIssuance);
});
