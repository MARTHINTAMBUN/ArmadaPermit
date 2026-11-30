import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createApp } from './index';
import { bootstrapAdmin } from './bootstrap';
import { createBackup, restoreBackup } from './maintenance';
import { CHECKLIST } from '../src/data/checklist';
import type { Permit, NumberConfig, UploadedDocument } from '../src/types';

type Snapshot = { permits: Permit[]; config: NumberConfig; permit?: Permit };
const origin = 'http://127.0.0.1:5173';
const password = 'Local-test-password-928!';

test('local HTTP workflow persists, isolates organizations, rejects stale decisions and restores complete backups', async () => {
  const root = await mkdtemp(join(tmpdir(), 'armada-local-'));
  const dataDir = join(root, 'store');
  await bootstrapAdmin(dataDir, { email: 'admin@example.test', name: 'Admin test', password });
  const { app } = await createApp({ dataDir, origin, logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  let closed = false;
  async function request(path: string, body?: unknown, cookie = '', method?: string) {
    const response = await fetch(`${base}/api${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Origin: origin, 'X-Armada-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { response, data: await response.json() };
  }
  async function login(email: string) {
    const { response, data } = await request('/login', { email, password });
    assert.equal(response.status, 200, JSON.stringify(data));
    const cookies = response.headers.getSetCookie();
    assert.ok(cookies.some(cookie => /httponly/i.test(cookie) && /samesite=strict/i.test(cookie)));
    return cookies.map(cookie => cookie.split(';')[0]).join('; ');
  }
  async function command(cookie: string, body: Record<string, unknown>): Promise<Snapshot> {
    const { response, data } = await request('/permits/action', body, cookie);
    assert.equal(response.status, 200, JSON.stringify(data));
    return data as Snapshot;
  }
  try {
    assert.equal((await request('/directory')).response.status, 401);
    assert.equal((await request('/session')).data.account, null);
    const admin = await login('admin@example.test');
    const forgedOrigin = await fetch(`${base}/api/directory/action`, { method: 'POST', headers: { Cookie: admin, Origin: 'http://untrusted.example', 'X-Armada-Request': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'addYard', name: 'Tidak boleh tersimpan' }) });
    assert.equal(forgedOrigin.status, 403);
    const noHeader = await fetch(`${base}/api/directory/action`, { method: 'POST', headers: { Cookie: admin, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'addYard', name: 'Tidak boleh tersimpan' }) });
    assert.equal(noHeader.status, 403);
    let directory = (await request('/directory/action', { action: 'addOrganization', name: 'Organisasi uji A' }, admin)).data;
    const organizationA = directory.organizations.find((item: { name: string }) => item.name === 'Organisasi uji A');
    directory = (await request('/directory/action', { action: 'addOrganization', name: 'Organisasi uji B' }, admin)).data;
    const organizationB = directory.organizations.find((item: { name: string }) => item.name === 'Organisasi uji B');
    for (const input of [
      { name: 'Vendor test A', email: 'vendor-a@example.test', role: 'vendor', organizationId: organizationA.id, password },
      { name: 'Vendor test B', email: 'vendor-b@example.test', role: 'vendor', organizationId: organizationB.id, password },
      { name: 'Safety test', email: 'safety@example.test', role: 'safety', password },
    ]) {
      const result = await request('/directory/action', { action: 'addAccount', input }, admin);
      assert.equal(result.response.status, 200, JSON.stringify(result.data));
      assert.ok(!JSON.stringify(result.data).includes(password));
    }
    const yardResult = await request('/directory/action', { action: 'addYard', name: 'Yard uji' }, admin);
    assert.equal(yardResult.response.status, 200);
    const vendorA = await login('vendor-a@example.test');
    const vendorB = await login('vendor-b@example.test');
    const safety = await login('safety@example.test');
    const limitedDirectory = await request('/directory', undefined, vendorA);
    assert.deepEqual(limitedDirectory.data.accounts.map((item: { email: string }) => item.email), ['vendor-a@example.test']);
    assert.deepEqual(limitedDirectory.data.organizations.map((item: { id: string }) => item.id), [organizationA.id]);
    assert.equal((await request('/directory/action', { action: 'addYard', name: 'Bukan admin' }, vendorA)).response.status, 403);
    const partial = await command(vendorA, {
      action: 'saveDraft',
      info: { yard: '', pic: '', vendor: '', email: '', phone: '', fleetType: '', otherType: '', plate: '' },
      checklist: Object.fromEntries(CHECKLIST.map(item => [item.id, { condition: '', note: '' }])),
    });
    assert.equal(partial.permit?.status, 'draft');
    assert.equal(partial.permit?.phone, '');
    assert.equal((await request('/permits/action', { action: 'submitPermit', id: partial.permit!.id, expectedUpdatedAt: partial.permit!.updatedAt, signature: { name: 'Vendor test A', confirmed: true } }, vendorA)).response.status, 400);
    const image = await sharp({ create: { width: 48, height: 48, channels: 3, background: '#cccccc' } }).jpeg().toBuffer();
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'evidence.jpg');
    const upload = await fetch(`${base}/api/photos`, { method: 'POST', headers: { Origin: origin, 'X-Armada-Request': '1', Cookie: vendorA }, body: form });
    assert.equal(upload.status, 200);
    const photo = await upload.json() as UploadedDocument;
    assert.ok(photo.id);
    assert.ok(photo.size <= 102400);
    assert.equal((await fetch(`${base}${photo.dataUrl}`, { headers: { Cookie: vendorB } })).status, 404);
    const info = { yard: 'Yard uji', pic: 'PIC uji', vendor: 'Organisasi uji A', email: 'vendor-a@example.test', phone: '081234567890', fleetType: 'Trailer', otherType: '', plate: 'B 1234 UJI' };
    const checklist = Object.fromEntries(CHECKLIST.map(item => [item.id, { condition: 'OK', note: '', ...(item.document ? { image: photo } : {}) }]));
    const created = await command(vendorA, { action: 'saveDraft', info, checklist });
    let permit = created.permit ?? created.permits[0];
    assert.equal(permit.status, 'draft');
    assert.equal(permit.organizationId, organizationA.id);
    const original = permit;
    const changed = await command(vendorA, { action: 'saveDraft', id: permit.id, info: { ...info, plate: 'B 2345 UJI' }, checklist, expectedUpdatedAt: permit.updatedAt });
    permit = changed.permits.find(item => item.id === permit.id)!;
    assert.equal(permit.plate, 'B 2345 UJI');
    assert.equal((await request('/permits/action', { action: 'saveDraft', id: permit.id, info, checklist, expectedUpdatedAt: original.updatedAt }, vendorA)).response.status, 409);
    assert.deepEqual((await request('/permits', undefined, vendorB)).data.permits, []);
    assert.equal((await request('/permits/action', { action: 'submitPermit', id: permit.id, expectedUpdatedAt: permit.updatedAt, signature: { name: 'Vendor test B', confirmed: true } }, vendorB)).response.status, 404);
    assert.equal((await request('/permits/action', { action: 'startReview', id: permit.id, expectedUpdatedAt: permit.updatedAt }, vendorA)).response.status, 403);
    const submitted = await command(vendorA, { action: 'submitPermit', id: permit.id, expectedUpdatedAt: permit.updatedAt, signature: { name: 'Vendor test A', confirmed: true } });
    permit = submitted.permits.find(item => item.id === permit.id)!;
    assert.equal(permit.status, 'submitted');
    const submittedVersion = permit.updatedAt;
    const concurrentReviews = await Promise.all([
      request('/permits/action', { action: 'startReview', id: permit.id, expectedUpdatedAt: submittedVersion }, safety),
      request('/permits/action', { action: 'startReview', id: permit.id, expectedUpdatedAt: submittedVersion }, safety),
    ]);
    assert.deepEqual(concurrentReviews.map(result => result.response.status).sort(), [200, 409]);
    const started = concurrentReviews.find(result => result.response.status === 200)!.data as Snapshot;
    permit = started.permits.find(item => item.id === permit.id)!;
    assert.equal(permit.status, 'safety_review');
    const review = { name: 'Safety test', date: new Date().toISOString(), note: 'Pemeriksaan uji selesai', items: Object.fromEntries(CHECKLIST.map(item => [item.id, { condition: 'OK', note: '', checked: true, exceptionAccepted: false }])) };
    const issued = await command(safety, { action: 'decide', id: permit.id, expectedUpdatedAt: permit.updatedAt, decision: 'approve', review, signature: { name: 'Safety test', confirmed: true }, code: 'CKG' });
    permit = issued.permits.find(item => item.id === permit.id)!;
    assert.equal(permit.status, 'issued');
    assert.ok(permit.permitNumber?.includes('CKG'));
    assert.equal(permit.safety?.name, 'Safety test');
    assert.ok(permit.history.some(entry => entry.role === 'safety' && entry.actor === 'Safety test'));
    const publicVerification = await request(`/verify/${permit.id}`);
    assert.equal(publicVerification.response.status, 200);
    assert.ok(!JSON.stringify(publicVerification.data).includes('vendor-a@example.test'));
    assert.ok(!JSON.stringify(publicVerification.data).includes('checklist'));
    const downloaded = await fetch(`${base}${photo.dataUrl}`, { headers: { Cookie: safety } });
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.headers.get('content-type'), 'image/jpeg');
    assert.equal((await downloaded.arrayBuffer()).byteLength, photo.size);
    const entered = await command(safety, { action: 'confirmUTEntry', id: permit.id, expectedUpdatedAt: permit.updatedAt, note: 'Tiba di yard uji' });
    permit = entered.permits.find(item => item.id === permit.id)!;
    const allowed = await command(safety, { action: 'decideUTOperation', id: permit.id, expectedUpdatedAt: permit.updatedAt, input: { status: 'allowed', note: 'Pemeriksaan operasional selesai' } });
    permit = allowed.permits.find(item => item.id === permit.id)!;
    assert.equal(permit.utDecision?.status, 'allowed');
    const revoked = await command(safety, { action: 'revokePermit', id: permit.id, expectedUpdatedAt: permit.updatedAt, reason: 'Pencabutan untuk pemeriksaan ulang' });
    permit = revoked.permits.find(item => item.id === permit.id)!;
    assert.ok(permit.revokedAt);
    assert.equal((await request('/permits/action', { action: 'decideUTOperation', id: permit.id, expectedUpdatedAt: permit.updatedAt, input: { status: 'allowed', note: 'Tidak boleh saat dicabut' } }, safety)).response.status, 400);
    const renewed = await command(vendorA, { action: 'renewPermit', id: permit.id, expectedUpdatedAt: permit.updatedAt });
    assert.equal(renewed.permit?.renewalOf, permit.id);
    assert.equal(renewed.permit?.status, 'draft');
    const read = await request('/notifications/read', { ids: ['notification-test'] }, vendorA, 'PUT');
    assert.equal(read.response.status, 200);
    assert.deepEqual((await request('/notifications/read', undefined, vendorA)).data.ids, ['notification-test']);
    assert.deepEqual((await request('/notifications/read', undefined, vendorB)).data.ids, []);
    const backupDir = join(root, 'backup');
    const backup = await createBackup(dataDir, backupDir);
    assert.equal(backup.photos, 1);
    await app.close();
    closed = true;
    const restoredDir = join(root, 'restored');
    await restoreBackup(backupDir, restoredDir);
    const restored = await createApp({ dataDir: restoredDir, origin, logger: false });
    try {
      assert.equal(restored.store.getPermit(permit.id)?.permitNumber, permit.permitNumber);
      assert.equal(restored.store.getPermit(permit.id)?.revokedAt, permit.revokedAt);
      assert.equal(restored.store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()?.n, 0);
      assert.equal(restored.store.db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    } finally { await restored.app.close(); }
  } finally {
    if (!closed) await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
