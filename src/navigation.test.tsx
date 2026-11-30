import { dom } from './test/dom';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, Outlet, Link, useNavigate } from 'react-router-dom';
import { NavigationGuardProvider, useUnsavedChanges } from './navigation';
import React, { act } from 'react';

after(() => dom.window.close());

async function mountEditor() {
  function Editor() {
    const { runWithoutGuard } = useUnsavedChanges(true);
    const navigate = useNavigate();
    return <main><p>Input editor dipertahankan</p><Link to="/list" data-action="leave">Daftar</Link><button data-action="save" onClick={() => runWithoutGuard(() => navigate('/list'))}>Simpan dan kembali</button></main>;
  }
  const router = createMemoryRouter([{ element: <NavigationGuardProvider><Outlet/></NavigationGuardProvider>, children: [
    { path: '/editor', element: <Editor/> },
    { path: '/list', element: <main>Daftar pengajuan</main> },
  ] }], { initialEntries: ['/list', '/editor'], initialIndex: 1, future: { v7_relativeSplatPath: true } });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(<RouterProvider router={router} future={{ v7_startTransition: true }}/>); });
  async function click(selector: string) {
    const element = document.querySelector<HTMLElement>(selector);
    assert.ok(element, `Missing interactive control: ${selector}`);
    await act(async () => { element.click(); });
  }
  async function dialogAction(index: number) {
    const buttons = document.querySelectorAll<HTMLButtonElement>('[role="dialog"] .dialog-footer button');
    assert.ok(buttons[index]);
    await act(async () => { buttons[index].click(); });
  }
  async function cleanup() {
    await act(async () => { root.unmount(); });
    router.dispose();
    container.remove();
  }
  return { router, click, dialogAction, cleanup };
}

test('dirty route navigation stays on the editor until discard is confirmed', async () => {
  const app = await mountEditor();
  try {
    await app.click('[data-action="leave"]');
    assert.equal(app.router.state.location.pathname, '/editor');
    assert.equal(app.router.state.blockers.size, 1);
    await app.dialogAction(0);
    assert.equal(app.router.state.location.pathname, '/editor');
    assert.ok(document.querySelector('[data-action="save"]'));
    await app.click('[data-action="leave"]');
    await app.dialogAction(1);
    assert.equal(app.router.state.location.pathname, '/list');
    assert.equal(document.querySelector('[data-action="save"]'), null);
  } finally { await app.cleanup(); }
});

test('browser Back cannot silently discard a dirty editor', async () => {
  const app = await mountEditor();
  try {
    await act(async () => { await app.router.navigate(-1); });
    assert.equal(app.router.state.location.pathname, '/editor');
    await app.dialogAction(0);
    assert.equal(app.router.state.location.pathname, '/editor');
    await act(async () => { await app.router.navigate(-1); });
    await app.dialogAction(1);
    assert.equal(app.router.state.location.pathname, '/list');
  } finally { await app.cleanup(); }
});

test('successful save navigation bypasses discard without leaving a stale blocker', async () => {
  const app = await mountEditor();
  try {
    await app.click('[data-action="save"]');
    assert.equal(app.router.state.location.pathname, '/list');
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await act(async () => { await app.router.navigate('/editor'); });
    await app.click('[data-action="leave"]');
    assert.equal(app.router.state.location.pathname, '/editor');
    await app.dialogAction(0);
  } finally { await app.cleanup(); }
});
