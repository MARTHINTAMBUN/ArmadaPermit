import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './index';
import { bootstrapAdmin } from './bootstrap';

const origin = 'http://127.0.0.1:5173';
const password = 'Private-account-password-319!';

test('deactivation and password reset permanently invalidate old sessions without exposing credentials', async () => {
  const root = await mkdtemp(join(tmpdir(), 'armada-sessions-'));
  const adminAccount = await bootstrapAdmin(root, { email: 'admin@example.test', name: 'Admin test', password });
  await assert.rejects(bootstrapAdmin(root, { email: 'replacement@example.test', name: 'Admin pengganti', password: 'Replacement-password-915!' }));
  const { app, store } = await createApp({ dataDir: root, origin, logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api`;
  async function request(path: string, body?: unknown, cookie = '') {
    const response = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: origin, 'X-Armada-Request': '1', ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ') };
  }
  async function login(email: string, secret = password) {
    const result = await request('/login', { email, password: secret });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.cookie;
  }
  try {
    assert.equal((await request('/login', { email: 'admin@example.test', password: 'incorrect-password' })).status, 401);
    const admin = await login('admin@example.test');
    const selfDeactivate = await request('/directory/action', { action: 'setAccountActive', id: adminAccount.id, active: false }, admin);
    assert.equal(selfDeactivate.status, 400);
    assert.equal((await request('/session', undefined, admin)).data.account.id, adminAccount.id);
    const createdOrg = await request('/directory/action', { action: 'addOrganization', name: 'Organisasi sesi uji' }, admin);
    assert.equal(createdOrg.status, 200);
    const organizationId = createdOrg.data.organizations[0].id;
    const input = { name: 'Vendor sesi uji', email: 'vendor@example.test', role: 'vendor', organizationId, password };
    const added = await request('/directory/action', { action: 'addAccount', input }, admin);
    assert.equal(added.status, 200);
    const account = added.data.accounts.find((item: { email: string }) => item.email === input.email);
    const vendorCookie = await login(input.email);
    const dbAccount = store.db.prepare('SELECT password_hash FROM accounts WHERE id=?').get(account.id);
    assert.ok(dbAccount && typeof dbAccount.password_hash === 'string');
    assert.notEqual(dbAccount.password_hash, password);
    assert.ok(!JSON.stringify(added.data).includes('password_hash'));
    assert.ok(!JSON.stringify(added.data).includes(password));
    const duplicateEmail = await request('/directory/action', { action: 'addAccount', input: { ...input, name: 'Vendor duplikat', email: 'VENDOR@example.test' } }, admin);
    assert.equal(duplicateEmail.status, 409);
    const disabled = await request('/directory/action', { action: 'setOrganizationActive', id: organizationId, active: false }, admin);
    assert.equal(disabled.status, 200);
    assert.equal((await request('/permits', undefined, vendorCookie)).status, 401);
    const restored = await request('/directory/action', { action: 'setOrganizationActive', id: organizationId, active: true }, admin);
    assert.equal(restored.status, 200);
    assert.equal((await request('/permits', undefined, vendorCookie)).status, 401);
    const reauthenticatedCookie = await login(input.email);
    const newPassword = 'Different-private-password-512!';
    const reset = await request('/directory/action', { action: 'updateAccount', id: account.id, input: { ...input, password: newPassword } }, admin);
    assert.equal(reset.status, 200);
    assert.equal((await request('/permits', undefined, reauthenticatedCookie)).status, 401);
    assert.equal((await request('/login', { email: input.email, password })).status, 401);
    const newCookie = await login(input.email, newPassword);
    assert.equal((await request('/permits', undefined, newCookie)).status, 200);
    const logout = await request('/logout', {}, newCookie);
    assert.equal(logout.status, 200);
    assert.equal((await request('/permits', undefined, newCookie)).status, 401);
    assert.equal((await request('/session', undefined, newCookie)).data.account, null);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
