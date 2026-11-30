import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixturePermits } from '../data/fixtures';
import { permitActivity, permitActivityShares } from './permitActivity';

for (const timezone of ['Asia/Jakarta', 'America/Los_Angeles']) {
  test(`dashboard activity counts local calendar days rather than UTC prefixes in ${timezone}`, () => {
    const previous = process.env.TZ;
    process.env.TZ = timezone;
    try {
      const now = new Date(2027, 0, 1, 12);
      const timestamp = now.getTime();
      assert.deepEqual(permitActivity(fixturePermits(now), now).map(day => day.total), [1, 1, 1, 1, 1, 1, 1]);
      const records = [
        new Date(2026, 11, 25, 23, 59, 59, 999),
        new Date(2026, 11, 26, 0),
        new Date(2027, 0, 1, 0),
        new Date(2027, 0, 1, 23, 59, 59, 999),
        new Date(2027, 0, 2, 0),
      ].map(date => ({ createdAt: date.toISOString() }));
      const days = permitActivity([...records, { createdAt: 'invalid date' }], now);
      assert.deepEqual(days.map(day => day.total), [1, 0, 0, 0, 0, 0, 2]);
      assert.equal(days.at(-1)!.label, now.toLocaleDateString('id-ID', { weekday: 'short' }));
      assert.equal(now.getTime(), timestamp);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

test('daily shares are measured against the seven-day total and report rounding', () => {
  const days = [{ label: 'Sen', total: 3 }, { label: 'Sel', total: 1 }, { label: 'Rab', total: 0 }];
  const { days: shares, total, rounded } = permitActivityShares(days);
  assert.equal(total, 4);
  assert.deepEqual(shares.map(day => day.share), [75, 25, 0]);
  assert.deepEqual(shares.map(day => day.display), ['75,0', '25,0', '0,0']);
  assert.equal(rounded, false);
  const uneven = permitActivityShares([{ label: 'Sen', total: 1 }, { label: 'Sel', total: 2 }]);
  assert.deepEqual(uneven.days.map(day => day.share), [33.3, 66.7]);
  assert.equal(uneven.rounded, false);
  assert.deepEqual(permitActivityShares([{ label: 'Sen', total: 1 }, { label: 'Sel', total: 1 }, { label: 'Rab', total: 1 }]).days.map(day => day.share), [33.3, 33.3, 33.3]);
  assert.equal(permitActivityShares([{ label: 'Sen', total: 1 }, { label: 'Sel', total: 1 }, { label: 'Rab', total: 1 }]).rounded, true);
  const empty = permitActivityShares([{ label: 'Sen', total: 0 }]);
  assert.deepEqual({ total: empty.total, share: empty.days[0].share, display: empty.days[0].display, rounded: empty.rounded }, { total: 0, share: 0, display: '0,0', rounded: false });
});
