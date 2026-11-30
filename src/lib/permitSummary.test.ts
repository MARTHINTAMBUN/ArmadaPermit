import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLIST } from '../data/checklist';
import type { Review } from '../types';
import { summarizePermitReview } from './permitSummary';

const requiredCount = CHECKLIST.filter(item => item.priority !== 'blue').length;
const reviewedItems = (): Review['items'] => Object.fromEntries(CHECKLIST.map(item => [item.id, {
  condition: 'OK', note: '', checked: true, exceptionAccepted: false,
}]));

test('paper summary excludes optional lashing from its denominator', () => {
  const items = reviewedItems();
  const complete = summarizePermitReview(items);
  for (const item of CHECKLIST.filter(item => item.priority === 'blue')) {
    items[item.id] = { ...items[item.id], condition: 'NOT OK' };
  }
  assert.deepEqual(summarizePermitReview(items), complete);
  assert.equal(complete.groups.some(row => row.group === 'C'), false);
});

test('row percentages include N/A and overall percentages use weighted item counts', () => {
  const items = reviewedItems();
  items[4] = { ...items[4], condition: 'NOT OK' };
  items[5] = { ...items[5], condition: 'N/A' };
  const result = summarizePermitReview(items);
  assert.deepEqual(result.overall.counts, { OK: requiredCount - 2, 'NOT OK': 1, 'N/A': 1 });
  assert.equal(result.groups.find(row => row.group === 'A')!.percentages['NOT OK'], 25);
  assert.equal(result.groups.find(row => row.group === 'B')!.percentages['N/A'], 25);
  assert.ok(Math.abs(result.overall.percentages.OK - (requiredCount - 2) / requiredCount * 100) < 1e-10);
  assert.ok(Math.abs(result.overall.percentages['NOT OK'] - 1 / requiredCount * 100) < 1e-10);
});

test('missing crew KTP reviews remain incomplete instead of becoming OK or N/A', () => {
  const items = reviewedItems();
  delete items[30];
  delete items[31];
  const result = summarizePermitReview(items);
  assert.equal(result.overall.total, requiredCount);
  assert.equal(result.overall.missing, 2);
  assert.deepEqual(result.overall.counts, { OK: requiredCount - 2, 'NOT OK': 0, 'N/A': 0 });
  const documents = result.groups.find(row => row.group === 'F')!;
  assert.equal(documents.missing, 2);
  assert.equal(documents.percentages.OK, 60);
});

test('an empty historical review cannot appear fully compliant', () => {
  const result = summarizePermitReview({});
  assert.equal(result.overall.missing, requiredCount);
  assert.deepEqual(result.overall.percentages, { OK: 0, 'NOT OK': 0, 'N/A': 0 });
});

test('unrecognized item IDs cannot inflate the paper totals', () => {
  const items = reviewedItems();
  const before = summarizePermitReview(items);
  items[999] = { condition: 'OK', checked: true, exceptionAccepted: false, note: '' };
  assert.deepEqual(summarizePermitReview(items), before);
});
