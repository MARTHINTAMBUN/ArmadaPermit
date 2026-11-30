import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixturePermits } from '../data/fixtures';
import type { AuditEntry, Permit } from '../types';
import { recordUTDecision, recordUTEntry } from './fleetOperation';

const officer: AuditEntry = { id: 'entry', date: '2026-11-27T01:00:00.000Z', actor: 'Petugas Safety', role: 'safety', action: '', note: '' };
const decision: AuditEntry = { ...officer, id: 'decision', date: '2026-11-27T02:00:00.000Z', actor: 'Petugas Pre-Delivery' };
const issued = (): Permit => ({ ...fixturePermits()[0], issuedAt: '2026-11-19T01:00:00.000Z' });
const entered = () => recordUTEntry(issued(), ' Kedatangan dikonfirmasi di UT. ', officer);

test('entry does not grant loading permission and decisions cannot precede entry', () => {
  const permit = issued();
  for (const status of ['allowed', 'returned'] as const) {
    assert.throws(() => recordUTDecision(permit, { status, note: 'Hasil pemeriksaan di lapangan.' }, decision), Error);
  }
  const result = entered();
  assert.equal(result.utDecision, undefined);
  assert.deepEqual(result.utEntry, { note: 'Kedatangan dikonfirmasi di UT.', recordedAt: officer.date, recordedBy: officer.actor });
  assert.equal(permit.utEntry, undefined);
  assert.throws(() => recordUTEntry(result, '', decision), Error);
});

test('only officers can record entry and operational decisions', () => {
  for (const role of ['vendor', 'admin']) {
    assert.throws(() => recordUTEntry(issued(), '', { ...officer, role }), Error);
    assert.throws(() => recordUTDecision(entered(), { status: 'allowed', note: '' }, { ...decision, role }), Error);
  }
  const draft = { ...issued(), status: 'draft' as const };
  assert.throws(() => recordUTEntry(draft, '', officer), Error);
  assert.throws(() => recordUTDecision({ ...draft, utEntry: entered().utEntry }, { status: 'returned', note: 'Armada dikembalikan ke vendor.' }, decision), Error);
});

test('invalid permits cannot grant entry or loading, but an entered fleet can be returned', () => {
  const base = entered();
  for (const patch of [{ revokedAt: officer.date }, { issuedAt: '2026-09-01T00:00:00.000Z' }, { issuedAt: undefined }]) {
    const invalid = { ...issued(), ...patch };
    assert.throws(() => recordUTEntry(invalid, '', officer), Error);
    const inside = { ...base, ...patch };
    assert.throws(() => recordUTDecision(inside, { status: 'allowed', note: '' }, decision), Error);
    const returned = recordUTDecision(inside, { status: 'returned', note: 'Armada dikembalikan karena izin tidak aktif.' }, decision);
    assert.equal(returned.utDecision?.status, 'returned');
    assert.equal(returned.revokedAt, inside.revokedAt);
    assert.equal(returned.issuedAt, inside.issuedAt);
  }
});

test('approval then return preserves entry, issuance, signatures, and both officers in audit', () => {
  const original = entered();
  const allowed = recordUTDecision(original, { status: 'allowed', note: '' }, decision);
  const updated = { ...officer, id: 'return', date: '2026-11-27T03:00:00.000Z' };
  const returned = recordUTDecision(allowed, { status: 'returned', note: 'Pemuatan dibatalkan setelah pemeriksaan ulang.' }, updated);
  assert.equal(allowed.utDecision?.status, 'allowed');
  assert.equal(returned.utDecision?.status, 'returned');
  assert.equal(returned.status, 'issued');
  assert.equal(returned.revokedAt, undefined);
  assert.equal(returned.permitNumber, original.permitNumber);
  assert.equal(returned.issuedAt, original.issuedAt);
  assert.deepEqual(returned.utEntry, original.utEntry);
  assert.deepEqual(returned.vendorSignature, original.vendorSignature);
  assert.deepEqual(returned.safety, original.safety);
  assert.deepEqual(returned.history.slice(-3).map(entry => [entry.actor, entry.date]), [[officer.actor, officer.date], [decision.actor, decision.date], [updated.actor, updated.date]]);
});

test('return and changed decisions require bounded trimmed reasons; duplicate decisions are rejected', () => {
  const base = entered();
  for (const note of ['', ' 123456789 ', 'x'.repeat(1001)]) {
    assert.throws(() => recordUTDecision(base, { status: 'returned', note }, decision), Error);
  }
  assert.throws(() => recordUTEntry(issued(), 'x'.repeat(1001), officer), Error);
  assert.throws(() => recordUTDecision(base, { status: 'allowed', note: 'x'.repeat(1001) }, decision), Error);
  const input = { status: 'returned' as const, note: ' 1234567890 ' };
  const returned = recordUTDecision(base, input, decision);
  assert.equal(returned.utDecision?.note, '1234567890');
  assert.throws(() => recordUTDecision(returned, input, officer), Error);
  assert.throws(() => recordUTDecision(returned, { status: 'allowed', note: '' }, officer), Error);
  const revised = recordUTDecision(returned, { status: 'allowed', note: 'Masalah telah ditangani dan diperiksa ulang.' }, officer);
  assert.equal(revised.utDecision?.status, 'allowed');
});
