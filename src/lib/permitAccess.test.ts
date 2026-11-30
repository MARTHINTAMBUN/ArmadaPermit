import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixturePermits } from '../data/fixtures';
import { visiblePermits } from './permitAccess';

test('vendor only sees its organization even when company display names match', () => {
  const permits = fixturePermits().slice(0, 2).map(item => ({ ...item, vendor: 'Nama yang sama' }));
  assert.deepEqual(visiblePermits(permits, { role: 'vendor', organizationId: 'vendor-1' }).map(item => item.id), ['arm-1']);
  assert.deepEqual(visiblePermits(permits, { role: 'vendor', organizationId: 'vendor-2' }).map(item => item.id), ['arm-2']);
});
test('logged-out and unassigned vendor identities see no permit data', () => {
  const permits = fixturePermits();
  assert.deepEqual(visiblePermits(permits, null), []);
  assert.deepEqual(visiblePermits(permits, { role: 'vendor' }), []);
});
test('internal roles retain the shared operational data', () => {
  const permits = fixturePermits().slice(0, 2);
  assert.deepEqual(visiblePermits(permits, { role: 'admin' }).map(item => item.id), ['arm-1', 'arm-2']);
  assert.deepEqual(visiblePermits(permits, { role: 'safety' }).map(item => item.id), ['arm-1', 'arm-2']);
});
