import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuditEntry, Permit } from '../types';
import { deriveNotifications } from './notifications';

const issuedAt = new Date(2026, 0, 1, 12).toISOString();
const activeDay = new Date(2026, 0, 10, 12);
const expiringDay = new Date(2026, 0, 29, 12);
const expiryDay = new Date(2026, 1, 1, 23, 59);
const expiredDay = new Date(2026, 1, 2, 0, 1);

function permit(overrides: Partial<Permit> = {}): Permit {
  return {
    id: 'permit-a', number: 'ARM-TEST-001', createdAt: issuedAt, updatedAt: issuedAt,
    status: 'draft', yard: 'Yard pengujian', pic: 'PIC pengujian', vendor: 'Vendor pengujian',
    email: 'vendor@example.test', phone: '08123456789', fleetType: 'Trailer', otherType: '',
    plate: 'B 1000 TEST', checklist: {}, history: [], ...overrides,
  };
}

function audit(id: string, action: string, note = '', date = issuedAt): AuditEntry {
  return { id, action, note, date, actor: 'Pemeriksa pengujian', role: 'safety' };
}

test('empty and draft-only input produces no notifications for every role', () => {
  for (const role of ['vendor', 'safety', 'admin'] as const) {
    assert.deepEqual(deriveNotifications([], role, activeDay), []);
    assert.deepEqual(deriveNotifications([permit()], role, activeDay), []);
  }
});

test('vendor decisions come from recorded audit events, including earlier revisions', () => {
  const input = permit({ status: 'submitted', history: [
    audit('revision-1', 'Revisi diminta', 'Perbaiki STNK.'),
    audit('revision-2', 'Revisi diminta', 'Perbaiki KIR.'),
    audit('rejected-1', 'Pengajuan ditolak', 'Dokumen ditolak.'),
    audit('issued-1', 'Disetujui & permit diterbitkan', 'Nomor permit tercatat.'),
    audit('unrelated', 'Draft disimpan'),
  ] });
  const notifications = deriveNotifications([input], 'vendor', activeDay);
  assert.equal(notifications.length, 4);
  assert.equal(notifications.filter(item => item.kind === 'revision').length, 2);
  assert.equal(new Set(notifications.map(item => item.id)).size, 4);
  assert.ok(notifications.some(item => item.description.includes('Perbaiki KIR.')));
  assert.ok(notifications.every(item => item.permitId === input.id && item.date === issuedAt));
});

test('vendor status fallback does not invent event dates or duplicate audited decisions', () => {
  for (const status of ['revision', 'rejected', 'issued'] as const) {
    const item = permit({ status, issuedAt: status === 'issued' ? issuedAt : undefined, revisionReason: 'Lengkapi dokumen.' });
    const notifications = deriveNotifications([item], 'vendor', activeDay);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].kind, status);
    assert.equal(notifications[0].date, status === 'issued' ? issuedAt : null);
  }
  const item = permit({ status: 'revision', history: [audit('revision-1', 'Revisi diminta')] });
  assert.equal(deriveNotifications([item], 'vendor', activeDay).length, 1);
});

test('safety receives review queues and valid issued permits awaiting UT entry confirmation', () => {
  const input = [
    permit({ id: 'submitted', status: 'submitted', history: [audit('submit-1', 'Pengajuan dikirim')] }),
    permit({ id: 'review', status: 'safety_review', history: [audit('review-1', 'Review Safety / Pre-Delivery dimulai')] }),
    permit({ id: 'done', status: 'issued', issuedAt }),
    permit({ id: 'revision', status: 'revision' }),
    permit({ id: 'rejected', status: 'rejected' }),
  ];
  const notifications = deriveNotifications(input, 'safety', activeDay);
  assert.deepEqual(new Set(notifications.map(item => item.kind)), new Set(['submitted', 'review', 'ut_entry']));
  assert.deepEqual(new Set(notifications.map(item => item.permitId)), new Set(['submitted', 'review', 'done']));
  const noAudit = deriveNotifications([permit({ status: 'submitted' })], 'safety', activeDay);
  assert.equal(noAudit[0].date, null);
});

test('safety resubmission gets a new deterministic notification ID', () => {
  const first = permit({ status: 'submitted', history: [audit('submit-1', 'Pengajuan dikirim')] });
  const second = { ...first, history: [...first.history, audit('revision-1', 'Revisi diminta'), audit('submit-2', 'Pengajuan dikirim')] };
  const previous = deriveNotifications([first], 'safety', activeDay)[0];
  const next = deriveNotifications([second], 'safety', activeDay)[0];
  assert.notEqual(previous.id, next.id);
  assert.equal(next.id, deriveNotifications([second], 'safety', activeDay)[0].id);
});

test('vendor and admin get actual expiry reminders but safety does not', () => {
  const input = permit({ status: 'issued', issuedAt });
  for (const role of ['vendor', 'admin'] as const) {
    const notifications = deriveNotifications([input], role, expiringDay);
    const reminder = notifications.find(item => item.kind === 'expiring');
    assert.ok(reminder);
    assert.ok(reminder.description.includes('3 hari lagi'));
    assert.equal(reminder.id, deriveNotifications([input], role, new Date(2026, 0, 30, 12)).find(item => item.kind === 'expiring')?.id);
    assert.equal(deriveNotifications([input], role, activeDay).some(item => item.kind === 'expiring'), false);
    assert.equal(deriveNotifications([input], role, expiryDay).some(item => item.kind === 'expiring'), true);
    const expired = deriveNotifications([input], role, expiredDay).find(item => item.kind === 'expired');
    assert.ok(expired);
    assert.notEqual(expired.id, reminder.id);
    assert.equal(expired.date, reminder.date);
  }
  assert.deepEqual(deriveNotifications([input], 'safety', expiringDay).map(item => item.kind), ['ut_entry']);
});

test('invalid or absent issuance dates do not fabricate expiry notifications', () => {
  for (const value of [undefined, '', 'not-a-date', '2026-02-30']) {
    const input = permit({ status: 'issued', issuedAt: value });
    assert.deepEqual(deriveNotifications([input], 'admin', expiredDay), []);
    assert.equal(deriveNotifications([input], 'vendor', expiredDay).some(item => ['expiring', 'expired'].includes(item.kind)), false);
  }
});

test('vendor and admin see revocation instead of a misleading expiry reminder', () => {
  const revokedAt = new Date(2026, 0, 20, 12).toISOString();
  const input = permit({ status: 'issued', issuedAt, revokedAt, revocationReason: 'Izin dicabut karena dokumen tidak sesuai.' });
  const admin = deriveNotifications([input], 'admin', expiredDay);
  assert.equal(admin.length, 1);
  assert.equal(admin[0].kind, 'revoked');
  assert.equal(admin[0].date, revokedAt);
  assert.ok(admin[0].description.includes(input.revocationReason!));
  const vendor = deriveNotifications([input], 'vendor', expiredDay);
  assert.equal(vendor.some(item => ['expired', 'expiring'].includes(item.kind)), false);
  const revocation = vendor.find(item => item.kind === 'revoked');
  assert.equal(revocation?.date, revokedAt);
  assert.ok(revocation?.description.includes(input.revocationReason!));
});

test('derivation uses only supplied scoped permits without mutating them', () => {
  const scoped = [permit({ id: 'only-this-organization', status: 'revision' })];
  const before = JSON.stringify(scoped);
  const notifications = deriveNotifications(scoped, 'vendor', activeDay);
  assert.deepEqual(notifications.map(item => item.permitId), ['only-this-organization']);
  assert.equal(JSON.stringify(scoped), before);
});

test('IDs and ordering are stable across renders and input ordering', () => {
  const first = permit({ id: 'first', status: 'revision', history: [audit('first-event', 'Revisi diminta')] });
  const second = permit({ id: 'second', status: 'rejected', history: [audit('second-event', 'Pengajuan ditolak')] });
  const expected = deriveNotifications([first, second], 'vendor', activeDay);
  assert.deepEqual(deriveNotifications([second, first], 'vendor', activeDay), expected);
  assert.deepEqual(deriveNotifications([first, second, first], 'vendor', activeDay), expected);
});

test('malformed audit dates stay undated and arbitrary audit actions are ignored', () => {
  const input = permit({ history: [audit('bad-date', 'Revisi diminta', 'Dokumen perlu diperbaiki.', 'invalid'), audit('not-decision', '__proto__')] });
  const notifications = deriveNotifications([input], 'vendor', activeDay);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].kind, 'revision');
  assert.equal(notifications[0].date, null);
});

test('UT entry is a shared reviewer task, not a vendor or admin task', () => {
  const issued = permit({ status: 'issued', issuedAt });
  const pending = deriveNotifications([issued], 'safety', activeDay)[0];
  assert.equal(pending.kind, 'ut_entry');
  assert.equal(pending.permitId, issued.id);
  assert.equal(pending.date, issuedAt);
  assert.ok(pending.description.includes('hanya setelah armada benar-benar masuk'));
  const changed = { ...issued, updatedAt: new Date(2026, 0, 11, 12).toISOString() };
  assert.equal(deriveNotifications([changed], 'safety', activeDay)[0].id, pending.id);
  for (const role of ['vendor', 'admin'] as const) {
    assert.equal(deriveNotifications([issued], role, activeDay).some(item => item.kind === 'ut_entry'), false);
  }
});

test('recorded entry replaces the entry task with a distinct unread decision task', () => {
  const issued = permit({ status: 'issued', issuedAt });
  const entryTask = deriveNotifications([issued], 'safety', activeDay)[0];
  const readIds = new Set([entryTask.id]);
  assert.equal(deriveNotifications([issued], 'safety', activeDay).length, 1);
  const entered = { ...issued, utEntry: { recordedAt: activeDay.toISOString(), recordedBy: 'Petugas Safety', note: '' } };
  const tasks = deriveNotifications([entered], 'safety', activeDay);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, 'ut_decision');
  assert.equal(tasks[0].date, entered.utEntry.recordedAt);
  assert.equal(readIds.has(tasks[0].id), false);
  assert.equal(tasks[0].id, deriveNotifications([entered], 'safety', expiringDay)[0].id);
  assert.ok(tasks[0].description.includes('Menandai dibaca tidak menyelesaikan tugas ini'));
  for (const status of ['allowed', 'returned'] as const) {
    const decided = { ...entered, utDecision: { status, recordedAt: activeDay.toISOString(), recordedBy: 'Petugas Pre-Delivery', note: 'Keputusan telah dicatat.' } };
    assert.deepEqual(deriveNotifications([decided], 'safety', activeDay), []);
    assert.equal(decided.status, 'issued');
  }
});

test('invalid permits never create entry tasks, but recorded entry still requires a return decision', () => {
  const invalid = [
    permit({ status: 'issued', issuedAt, revokedAt: issuedAt }),
    permit({ status: 'issued', issuedAt }),
    permit({ status: 'issued' }),
    permit({ status: 'issued', issuedAt: 'invalid' }),
  ];
  for (const issued of invalid) {
    assert.deepEqual(deriveNotifications([issued], 'safety', expiredDay), []);
    const entered = { ...issued, utEntry: { recordedAt: activeDay.toISOString(), recordedBy: 'Petugas Safety', note: '' } };
    const pending = deriveNotifications([entered], 'safety', expiredDay);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].kind, 'ut_decision');
    assert.ok(pending[0].description.includes('Hanya keputusan armada dikembalikan dengan alasan'));
    const returned = { ...entered, utDecision: { status: 'returned' as const, recordedAt: expiredDay.toISOString(), recordedBy: 'Petugas Pre-Delivery', note: 'Permit tidak berlaku lagi.' } };
    assert.deepEqual(deriveNotifications([returned], 'safety', expiredDay), []);
  }
});

test('history never infers UT entry or a decision and decisions without entry never create a task', () => {
  const issued = permit({ status: 'issued', issuedAt, history: [
    audit('legacy', 'Kondisi operasional armada dikonfirmasi', 'Armada telah mengangkut unit.'),
    audit('decision', 'Keputusan operasional UT dicatat', 'Diizinkan memuat unit.'),
  ] });
  assert.deepEqual(deriveNotifications([issued], 'safety', activeDay).map(item => item.kind), ['ut_entry']);
  const decided = { ...issued, utDecision: { status: 'allowed' as const, recordedAt: issuedAt, recordedBy: 'Petugas Safety', note: '' } };
  assert.deepEqual(deriveNotifications([decided], 'safety', activeDay), []);
});

test('vendor receives recorded and updated UT decisions as events, not reviewer tasks', () => {
  const issued = permit({ status: 'issued', issuedAt, history: [
    audit('entry', 'Masuk UT dicatat'),
    audit('decision-1', 'Keputusan operasional UT dicatat', 'Diizinkan memuat / mengangkut unit.'),
    audit('decision-2', 'Keputusan operasional UT diperbarui', 'Armada dikembalikan karena kondisi tidak sesuai.'),
  ] });
  const events = deriveNotifications([issued], 'vendor', activeDay).filter(item => item.kind === 'ut_decision');
  assert.equal(events.length, 2);
  assert.notEqual(events[0].id, events[1].id);
  assert.ok(events.some(item => item.description.includes('Armada dikembalikan')));
  assert.equal(deriveNotifications([issued], 'vendor', activeDay).some(item => item.kind === 'ut_entry'), false);
  assert.deepEqual(deriveNotifications([issued], 'safety', activeDay).map(item => item.kind), ['ut_entry']);
  const noAudit = permit({ status: 'issued', issuedAt, utDecision: { status: 'allowed', recordedAt: issuedAt, recordedBy: 'Petugas Safety', note: '' } });
  assert.equal(deriveNotifications([noAudit], 'vendor', activeDay).some(item => item.kind === 'ut_decision'), false);
});
