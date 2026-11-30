import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixturePermits } from '../data/fixtures';
import { pendingUTStage, utFollowUp } from './utFollowUp';

const now = new Date(2026, 10, 20, 12);
const entered = {
  ...fixturePermits(now)[0],
  utEntry: { recordedAt: now.toISOString(), recordedBy: 'Petugas pengujian', note: '' },
};

test('invalid permits retain a return task after entry but never show an old approval as current loading permission', () => {
  for (const invalid of [{ revokedAt: now.toISOString() }, { issuedAt: '2026-01-01' }, { issuedAt: undefined }]) {
    const permit = { ...entered, ...invalid };
    assert.equal(pendingUTStage(permit, now)?.state, 'awaiting_decision');
    const approved = { ...permit, utDecision: { status: 'allowed' as const, recordedAt: now.toISOString(), recordedBy: 'Petugas pengujian', note: '' } };
    assert.equal(utFollowUp(approved, now)?.state, 'blocked');
    assert.equal(pendingUTStage(approved, now), null);
    assert.equal(utFollowUp({ ...approved, utDecision: { ...approved.utDecision, status: 'returned' } }, now)?.state, 'returned');
    assert.equal(pendingUTStage({ ...permit, utEntry: undefined }, now), null);
  }
});
