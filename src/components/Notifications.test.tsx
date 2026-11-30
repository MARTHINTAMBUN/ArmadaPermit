import { dom } from '../test/dom';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { fixturePermits } from '../data/fixtures';
import { deriveNotifications } from '../lib/notifications';
import { api } from '../lib/api';
import { localServer, TEST_PASSWORD } from '../test/localServer';
import Notifications from './Notifications';

after(() => dom.window.close());

async function until(predicate: () => boolean) {
  const deadline = Date.now() + 5000;
  while (!predicate() && Date.now() < deadline) await act(async () => { await delay(15); });
  assert.ok(predicate(), 'Expected asynchronous notification state did not arrive.');
}

test('server-persisted read state survives remount without completing a pending UT task', async () => {
  const server = await localServer();
  const permit = { ...fixturePermits()[0], issuedAt: new Date().toISOString(), revokedAt: undefined, utEntry: undefined, utDecision: undefined };
  const notifications = deriveNotifications([permit], 'safety');
  const ids = notifications.map(item => item.id);
  let unmount: (() => Promise<void>) | undefined;
  try {
    await api('/login', { method: 'POST', body: JSON.stringify({ email: 'admin@react.test', password: TEST_PASSWORD }) });
    await api('/directory/action', { method: 'POST', body: JSON.stringify({ action: 'addAccount', input: { name: 'Safety React', email: 'safety@react.test', role: 'safety', password: TEST_PASSWORD } }) });
    await api('/logout', { method: 'POST' });
    const session = await api<{ account: { id: string } }>('/login', { method: 'POST', body: JSON.stringify({ email: 'safety@react.test', password: TEST_PASSWORD }) });
    async function mount() {
      const container = document.createElement('div'); document.body.append(container);
      const router = createMemoryRouter([{ path: '*', element: <Notifications permits={[permit]} role="safety" accountId={session.account.id}/> }], { initialEntries: ['/portal'], future: { v7_relativeSplatPath: true } });
      const root = createRoot(container);
      await act(async () => root.render(<RouterProvider router={router} future={{ v7_startTransition: true }}/>));
      return async () => { await act(async () => root.unmount()); router.dispose(); container.remove(); };
    }
    unmount = await mount();
    await act(async () => document.querySelector<HTMLButtonElement>('.notifications-trigger')!.click());
    const markAll = [...document.querySelectorAll('button')].find(button => button.textContent === 'Tandai semua dibaca');
    assert.ok(markAll);
    await act(async () => markAll.click());
    await until(() => ids.every(id => server.store.getReadNotifications(session.account.id).includes(id)));
    assert.ok(document.querySelector('[aria-label*="1 tindak lanjut UT menunggu"]'));
    await unmount();
    unmount = await mount();
    await until(() => Boolean(document.querySelector('[aria-label="Notifikasi, 0 belum dibaca, 1 tindak lanjut UT menunggu"]')));
    await act(async () => document.querySelector<HTMLButtonElement>('.notifications-trigger')!.click());
    assert.ok(document.querySelector('a[href$="#operasional-ut"]'));
  } finally {
    if (unmount) await unmount();
    await server.close();
  }
});
