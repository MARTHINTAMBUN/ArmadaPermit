import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Permit } from '../types';
import { permitsCsv, readPermitQuery, resetPermitQuery, selectPermitRows, updatePermitQuery } from './permitTable';

const now = new Date(2026, 10, 20, 12);
function permit(id: string, changes: Partial<Permit> = {}): Permit {
  return { id, number: `ARM-${id}`, yard: 'Cakung', vendor: 'PT Armada', pic: 'PIC Cakung', plate: `B ${id}`, fleetType: 'Trailer', otherType: '', email: '', phone: '', createdAt: `2026-11-${id.padStart(2, '0')}T00:00:00Z`, updatedAt: '', status: 'submitted', checklist: {}, history: [], ...changes };
}

test('query parsing rejects unknown options and unsafe page boundaries without losing search or yard', () => {
  for (const page of ['0', '-1', '1.5', '1e2', 'Infinity', 'NaN', '9007199254740992']) {
    const query = readPermitQuery(new URLSearchParams({ page, pageSize: '0', status: 'constructor', validity: 'invented', sort: 'random', order: 'sideways', q: '  PIC  ', yard: 'Cakung' }));
    assert.deepEqual(query, { q: '  PIC  ', yard: 'Cakung', status: '', validity: '', ut: '', sort: 'date', order: 'desc', page: 1, pageSize: 6 });
  }
  assert.equal(readPermitQuery(new URLSearchParams('page=9007199254740991&pageSize=24')).page, Number.MAX_SAFE_INTEGER);
  assert.equal(readPermitQuery(new URLSearchParams('pageSize=24')).pageSize, 24);
});

test('query updates preserve unrelated repeated params and reset pagination only for view changes', () => {
  const original = new URLSearchParams('source=dashboard&source=saved&status=waiting_safety&page=3&pageSize=12');
  const sorted = updatePermitQuery(original, { sort: 'vendor', order: 'asc' });
  assert.equal(original.get('page'), '3');
  assert.deepEqual(sorted.getAll('source'), ['dashboard', 'saved']);
  assert.equal(sorted.get('status'), 'waiting_safety');
  assert.equal(sorted.get('page'), null);
  assert.equal(sorted.get('sort'), 'vendor');
  assert.equal(sorted.get('order'), 'asc');
  const paged = updatePermitQuery(sorted, { page: 2 });
  assert.equal(paged.get('page'), '2');
  assert.equal(paged.get('pageSize'), '12');
  assert.equal(updatePermitQuery(paged, { q: 'PIC' }).has('page'), false);
  assert.deepEqual([...resetPermitQuery(paged)], [['source', 'dashboard'], ['source', 'saved']]);
});

test('combined search, yard and waiting-safety filters include only the two waiting statuses', () => {
  const permits = [permit('1'), permit('2', { status: 'safety_review' }), permit('3', { status: 'issued' }), permit('4', { yard: 'Sangatta' }), permit('5', { pic: 'Orang lain', vendor: 'Vendor lain' })];
  const query = readPermitQuery(new URLSearchParams('q=%20pic%20cakung%20&yard=Cakung&status=waiting_safety&sort=number&order=asc'));
  assert.deepEqual(selectPermitRows(permits, query, now).matching.map(item => item.id), ['1', '2']);
  assert.deepEqual(selectPermitRows(permits, { ...query, q: 'vendor lain', status: 'submitted' }, now).matching.map(item => item.id), ['5']);
  assert.deepEqual(selectPermitRows(permits, { ...query, q: 'SANGATTA', yard: '' }, now).matching.map(item => item.id), ['4']);
});

test('validity filters do not include not-issued rows and respect revoked, expired and unknown states', () => {
  const permits = [permit('1'), permit('2', { status: 'issued', issuedAt: '2026-11-15' }), permit('3', { status: 'issued', issuedAt: '2026-10-25' }), permit('4', { status: 'issued', issuedAt: '2026-09-01' }), permit('5', { status: 'issued' }), permit('6', { status: 'issued', issuedAt: '2026-11-15', revokedAt: '2026-11-16' })];
  for (const [validity, id] of [['active', '2'], ['expiring', '3'], ['expired', '4'], ['unknown', '5'], ['revoked', '6']]) {
    assert.deepEqual(selectPermitRows(permits, readPermitQuery(new URLSearchParams({ validity })), now).matching.map(item => item.id), [id]);
  }
});

test('operational stage filters separate pending arrival, pending decision, and recorded decisions', () => {
  const permits = [
    permit('1', { status: 'issued', issuedAt: '2026-11-15' }),
    permit('2', { status: 'issued', issuedAt: '2026-11-15', utEntry: { recordedAt: '2026-11-16T08:00:00Z', recordedBy: 'Petugas', note: '' } }),
    permit('3', { status: 'issued', issuedAt: '2026-11-15', utEntry: { recordedAt: '2026-11-16T08:00:00Z', recordedBy: 'Petugas', note: '' }, utDecision: { status: 'returned', recordedAt: '2026-11-16T09:00:00Z', recordedBy: 'Petugas', note: 'Gerbang penuh.' } }),
    permit('4', { status: 'issued', issuedAt: '2026-09-01' }),
    permit('5'),
  ];
  for (const [ut, ids] of [['awaiting_entry', ['1']], ['awaiting_decision', ['2']], ['decided', ['3']]] as const) {
    assert.deepEqual(selectPermitRows(permits, readPermitQuery(new URLSearchParams({ ut })), now).matching.map(item => item.id), ids);
  }
});

test('export includes exactly the filtered sorted IDs across every page, not just the current page', () => {
  const permits = Array.from({ length: 17 }, (_, index) => permit(String(index + 1).padStart(2, '0'), { yard: index < 14 ? 'Cakung' : 'Sangatta', vendor: index % 2 ? 'PT B' : 'PT A' }));
  const query = readPermitQuery(new URLSearchParams('yard=Cakung&status=waiting_safety&sort=vendor&order=asc&page=2'));
  const result = selectPermitRows(permits, query, now);
  assert.equal(result.rows.length, 6);
  assert.equal(result.matching.length, 14);
  const allPages = Array.from({ length: result.pages }, (_, index) => selectPermitRows(permits, { ...query, page: index + 1 }, now).rows).flat();
  const csvNumbers = permitsCsv(result.matching, now).slice(1).split('\r\n').slice(1).map(row => row.split(',')[0].slice(1, -1));
  const csvIds = csvNumbers.map(number => permits.find(item => item.number === number)!.id);
  assert.deepEqual(csvIds, allPages.map(item => item.id));
  assert.deepEqual(result.matching.map(item => item.id), [...result.matching].sort((a, b) => a.vendor.localeCompare(b.vendor) || a.number.localeCompare(b.number)).map(item => item.id));
  assert.deepEqual(permits.map(item => item.id), Array.from({ length: 17 }, (_, index) => String(index + 1).padStart(2, '0')));
  const boundary = selectPermitRows(permits, { ...query, page: Number.MAX_SAFE_INTEGER }, now);
  assert.equal(boundary.page, 3);
  assert.equal(boundary.rows.length, 2);
  const empty = selectPermitRows([], query, now);
  assert.deepEqual({ page: empty.page, pages: empty.pages, rows: empty.rows }, { page: 1, pages: 1, rows: [] });
});

test('CSV keeps BOM, CRLF, quoting and spreadsheet formula neutralization', () => {
  const csv = permitsCsv([permit('1', { number: '=1+1', yard: '+SUM(A1)', vendor: '\t=HYPERLINK("bad")', pic: '@name', fleetType: '-42', plate: 'B, "123"', revocationReason: 'Baris satu\r\nBaris dua' })], now);
  assert.ok(csv.startsWith('\uFEFF"Nomor","Area yard"'));
  assert.ok(csv.includes('\r\n"\'=1+1","\'+SUM(A1)","\'\t=HYPERLINK(""bad"")","\'@name","\'-42","B, ""123"""'));
  assert.ok(csv.endsWith('"Baris satu\r\nBaris dua"'));
  assert.equal(permitsCsv([], now).split('\r\n').length, 1);
});

test('date sorting compares instants across supported timezone offsets with deterministic ties', () => {
  const permits = [
    permit('1', { createdAt: '2026-11-20T01:00:00+07:00' }),
    permit('2', { createdAt: '2026-11-19T20:00:00Z' }),
    permit('3', { createdAt: '2026-11-19T18:00:00Z' }),
  ];
  const query = readPermitQuery(new URLSearchParams('order=asc'));
  assert.deepEqual(selectPermitRows(permits, query, now).rows.map(item => item.id), ['1', '3', '2']);
  assert.deepEqual(selectPermitRows(permits, { ...query, order: 'desc' }, now).rows.map(item => item.id), ['2', '3', '1']);
});
