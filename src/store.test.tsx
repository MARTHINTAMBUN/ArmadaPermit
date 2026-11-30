import { dom } from './test/dom';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { NavigationGuardProvider } from './navigation';
import { DirectoryProvider, useDirectory, type DirectoryContextValue } from './directory';
import { AuthProvider, useAuth, type AuthContextValue } from './auth';
import { AppProvider, useApp, type AppContext } from './store';
import { emptyChecklist } from './data/checklist';
import { routePage } from './components/RoutePage';
import { localServer, TEST_PASSWORD } from './test/localServer';
import type { Permit } from './types';

dom.window.scrollTo = () => {};
after(() => dom.window.close());

async function until(predicate: () => boolean) {
  const deadline = Date.now() + 5000;
  while (!predicate() && Date.now() < deadline) await act(async () => { await delay(15); });
  assert.ok(predicate(), 'Expected asynchronous UI state did not arrive.');
}

test('real API providers persist incomplete drafts, preserve stale-edit conflicts and survive a failed page import', async () => {
  const server = await localServer();
  let auth!: AuthContextValue;
  let directory!: DirectoryContextValue;
  let workspace!: AppContext;
  let attempts = 0;
  const Page = routePage(async () => {
    if (++attempts === 1) throw new Error('Chunk unavailable');
    return { default: () => <h1>Recovered workspace</h1> };
  });
  function Probe() {
    auth = useAuth(); directory = useDirectory(); workspace = useApp();
    return <main><Page/></main>;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const router = createMemoryRouter([{ path: '*', element: <NavigationGuardProvider><AuthProvider><DirectoryProvider><AppProvider><Probe/></AppProvider></DirectoryProvider></AuthProvider></NavigationGuardProvider> }], { initialEntries: ['/login'], future: { v7_relativeSplatPath: true } });
  const root = createRoot(container);
  const originalError = console.error;
  console.error = () => {};
  try {
    await act(async () => root.render(<RouterProvider router={router} future={{ v7_startTransition: true }}/>));
    await until(() => !auth.loading);
    await act(async () => { await auth.login('admin@react.test', TEST_PASSWORD); });
    await until(() => workspace.ready && directory.ready);
    assert.equal(workspace.permits.length, 0);
    await act(async () => { await directory.addOrganization('Organisasi React'); });
    const organizationId = directory.organizations[0].id;
    await act(async () => { await directory.addAccount({ name: 'Vendor React', email: 'vendor@react.test', role: 'vendor', organizationId, password: TEST_PASSWORD }); });
    await act(async () => { auth.logout(); });
    await until(() => auth.account === null);
    await act(async () => { await auth.login('vendor@react.test', TEST_PASSWORD); });
    await until(() => workspace.ready && directory.ready);
    assert.deepEqual(directory.accounts.map(item => item.email), ['vendor@react.test']);
    const info = { yard: '', pic: '', vendor: '', email: '', phone: '', fleetType: '', otherType: '', plate: '' };
    let saved!: Permit;
    await act(async () => { saved = await workspace.saveDraft(info, emptyChecklist()); });
    assert.equal(server.store.getPermit(saved.id)?.status, 'draft');
    assert.equal(server.store.getPermit(saved.id)?.organizationId, organizationId);
    await act(async () => { await workspace.saveDraft({ ...info, plate: 'B 915 UJI' }, emptyChecklist(), saved.id, saved.updatedAt); });
    await act(async () => { await assert.rejects(workspace.saveDraft({ ...info, plate: 'STALE' }, emptyChecklist(), saved.id, saved.updatedAt), error => error instanceof Error && 'status' in error && error.status === 409); });
    assert.equal(server.store.getPermit(saved.id)?.plate, 'B 915 UJI');
    const retry = [...document.querySelectorAll('button')].find(button => button.textContent === 'Coba muat halaman lagi');
    assert.ok(retry);
    await act(async () => retry.click());
    await until(() => document.querySelector('h1')?.textContent === 'Recovered workspace');
    assert.equal(workspace.permits.find(item => item.id === saved.id)?.plate, 'B 915 UJI');
    await act(async () => { await auth.refresh(); await workspace.refresh(); });
    assert.equal(auth.account?.email, 'vendor@react.test');
    assert.equal(workspace.permits.find(item => item.id === saved.id)?.plate, 'B 915 UJI');
  } finally {
    console.error = originalError;
    await act(async () => root.unmount());
    router.dispose(); container.remove();
    await server.close();
  }
});
