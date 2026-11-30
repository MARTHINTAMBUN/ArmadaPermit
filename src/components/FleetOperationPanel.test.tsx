import { dom } from '../test/dom';
import { after, test } from 'node:test';
import { setTimeout as nextTask } from 'node:timers/promises';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { NavigationGuardProvider } from '../navigation';
import { fixturePermits } from '../data/fixtures';
import type { Permit } from '../types';
import FleetOperationPanel from './FleetOperationPanel';

after(() => dom.window.close());

type PanelProps = React.ComponentProps<typeof FleetOperationPanel>;
const entry = { recordedAt: '2026-11-20T09:00:00.000Z', recordedBy: 'Petugas Masuk UT', note: 'Kedatangan diperiksa di gerbang UT.' };
const decision = { status: 'allowed' as const, recordedAt: '2026-11-20T10:00:00.000Z', recordedBy: 'Petugas Keputusan UT', note: 'Pemeriksaan area muat selesai.' };
function issuedPermit(): Permit { return { ...fixturePermits()[0], issuedAt: new Date().toISOString() }; }
function button(text: string, scope: ParentNode = document): HTMLButtonElement {
  const result = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === text);
  assert.ok(result, `Missing button: ${text}`);
  return result;
}
function dialog(): HTMLElement {
  const result = document.querySelector<HTMLElement>('[role="dialog"]');
  assert.ok(result, 'Expected an open dialog');
  return result;
}
async function click(target: HTMLElement) { await act(async () => { target.click(); }); }
async function escape() {
  await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  // Radix restores focus in a deferred unmount callback.
  await act(async () => { await nextTask(0); });
}
async function setNote(value: string) {
  const input = dialog().querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
async function setDecision(value: 'allowed' | 'returned') {
  const input = dialog().querySelector('select')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
}
async function confirm() { await click(dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!); }
async function submit() { await act(async () => { dialog().querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); }); }
async function mount(overrides: Partial<PanelProps> = {}) {
  const props: PanelProps = {
    permit: issuedPermit(), role: 'safety',
    onEnter: () => assert.fail('Unexpected UT entry save'),
    onDecide: () => assert.fail('Unexpected UT decision save'),
    ...overrides,
  };
  let updateProps: React.Dispatch<React.SetStateAction<PanelProps>>;
  function Harness() {
    const [current, setCurrent] = useState(props);
    updateProps = setCurrent;
    return <FleetOperationPanel {...current}/>;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const router = createMemoryRouter([
    { path: '/', element: <NavigationGuardProvider><Harness/></NavigationGuardProvider> },
    { path: '/other', element: <p>Halaman lain</p> },
  ], { future: { v7_relativeSplatPath: true } });
  const root = createRoot(container);
  await act(async () => { root.render(<RouterProvider router={router} future={{ v7_startTransition: true }}/>); });
  return {
    container, router, props,
    async update(changes: Partial<PanelProps>) { await act(async () => { updateProps(current => ({ ...current, ...changes })); }); },
    async cleanup() {
      await act(async () => { root.unmount(); });
      await act(async () => { await nextTask(0); });
      router.dispose();
      container.remove();
    },
  };
}

test('Escape closes the entry dialog without saving and restores its trigger focus', async () => {
  const view = await mount();
  try {
    const trigger = button('Konfirmasi masuk UT', view.container);
    trigger.focus();
    await click(trigger);
    assert.match(dialog().textContent!, /Masuk UT belum mengizinkan memuat/);
    await escape();
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.activeElement === trigger, true, 'Focus returns to the entry trigger');
  } finally { await view.cleanup(); }
});

test('issued permission remains pending until actual entry is checked and saved separately', async () => {
  const calls: unknown[][] = [];
  const view = await mount({ onEnter: (...args) => { calls.push(args); } });
  try {
    await click(button('Konfirmasi masuk UT', view.container));
    assert.equal(dialog().querySelector('select'), null);
    assert.equal(button('Simpan konfirmasi masuk UT').disabled, true);
    await submit();
    assert.equal(calls.length, 0);
    await setNote('  Pemeriksaan gerbang selesai.  ');
    await confirm();
    await submit();
    assert.deepEqual(calls, [['Pemeriksaan gerbang selesai.', view.props.permit.updatedAt]]);
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally { await view.cleanup(); }
});


test('return requires a trimmed reason and keeps form data after invalid input', async () => {
  const calls: unknown[][] = [];
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry }, onDecide: (...args) => { calls.push(args); } });
  try {
    await click(button('Catat keputusan UT', view.container));
    await setDecision('returned');
    await setNote('     pendek     ');
    await confirm();
    await submit();
    assert.equal(calls.length, 0);
    assert.match(dialog().textContent!, /minimal 10 dan maksimal 1000/);
    assert.equal(dialog().querySelector('textarea')!.value, '     pendek     ');
    assert.equal(dialog().querySelector('select')!.value, 'returned');
    assert.equal(dialog().querySelector<HTMLInputElement>('input')!.checked, true);
    await setNote('  Armada batal memuat karena muatan belum siap.  ');
    await submit();
    assert.deepEqual(calls, [[{ status: 'returned', note: 'Armada batal memuat karena muatan belum siap.' }, view.props.permit.updatedAt]]);
  } finally { await view.cleanup(); }
});

for (const state of ['revoked', 'expired', 'unknown'] as const) {
  function invalidPermit(): Permit {
    return { ...issuedPermit(), ...(state === 'revoked' ? { revokedAt: new Date().toISOString() } : { issuedAt: state === 'expired' ? '2000-01-01T00:00:00.000Z' : undefined }) };
  }
  test(`${state} permit cannot confirm entry or infer entry from an old decision`, async () => {
    const view = await mount({ permit: { ...invalidPermit(), utDecision: decision } });
    try {
      assert.equal(view.container.querySelector('button'), null);
      assert.match(view.container.textContent!, /Belum ada konfirmasi armada masuk UT/);
      assert.match(view.container.textContent!, /hanya merupakan riwayat dan tidak dapat digunakan/);
    } finally { await view.cleanup(); }
  });
  test(`${state} permit retains historical decision evidence, disables loading, and permits return after entry`, async () => {
    const calls: unknown[][] = [];
    const view = await mount({ permit: { ...invalidPermit(), utEntry: entry, utDecision: decision }, onDecide: (...args) => { calls.push(args); } });
    try {
      assert.match(view.container.textContent!, /Petugas Keputusan UT/);
      assert.match(view.container.textContent!, /Pemeriksaan area muat selesai/);
      assert.match(view.container.textContent!, /Waktu pencatatan keputusan/);
      assert.match(view.container.textContent!, /hanya merupakan riwayat dan tidak dapat digunakan/);
      await click(button('Perbarui keputusan UT', view.container));
      assert.equal(dialog().querySelector<HTMLOptionElement>('option[value="allowed"]')!.disabled, true);
      assert.equal(button('Simpan keputusan UT').disabled, true);
      await confirm();
      await setNote('Pemeriksaan terakhir tidak lagi mengizinkan pemuatan.');
      await submit();
      assert.equal(calls.length, 0);
      assert.match(dialog().textContent!, /Keputusan diizinkan memuat \/ mengangkut unit tidak dapat disimpan/);
      await setDecision('returned');
      await submit();
      assert.deepEqual(calls, [[{ status: 'returned', note: 'Pemeriksaan terakhir tidak lagi mengizinkan pemuatan.' }, view.props.permit.updatedAt]]);
    } finally { await view.cleanup(); }
  });
}

test('decision updates need a new reason and reject identical duplicates without losing input', async () => {
  const calls: unknown[][] = [];
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry, utDecision: decision }, onDecide: (...args) => { calls.push(args); } });
  try {
    await click(button('Perbarui keputusan UT', view.container));
    await confirm();
    await submit();
    assert.equal(calls.length, 0);
    await setNote(decision.note);
    await submit();
    assert.equal(calls.length, 0);
    assert.match(dialog().textContent!, /Keputusan dan catatan sama/);
    await setDecision('returned');
    await setNote('Pemeriksaan ulang menemukan kendala pada area muat.');
    await submit();
    assert.deepEqual(calls, [[{ status: 'returned', note: 'Pemeriksaan ulang menemukan kendala pada area muat.' }, view.props.permit.updatedAt]]);
  } finally { await view.cleanup(); }
});

for (const role of ['vendor', 'admin'] as const) {
  test(`${role} can read UT evidence but cannot edit entry or decisions`, async () => {
    const view = await mount({ role });
    try {
      assert.equal(view.container.querySelector('button'), null);
      await view.update({ permit: { ...view.props.permit, utEntry: entry, utDecision: decision } });
      assert.equal(view.container.querySelector('button'), null);
      assert.match(view.container.textContent!, /Petugas Masuk UT/);
      assert.match(view.container.textContent!, /Petugas Keputusan UT/);
      assert.match(view.container.textContent!, /hanya dapat melihat catatan/);
    } finally { await view.cleanup(); }
  });
}

test('stale version blocks entry save while retaining note and arrival confirmation', async () => {
  const view = await mount();
  try {
    await click(button('Konfirmasi masuk UT', view.container));
    await setNote('Catatan kedatangan yang belum disimpan.');
    await confirm();
    await view.update({ permit: { ...view.props.permit, updatedAt: '2026-11-27T12:00:00.000Z' } });
    assert.equal(button('Simpan konfirmasi masuk UT').disabled, true);
    await submit();
    assert.match(dialog().textContent!, /Data berubah sejak formulir dibuka/);
    assert.equal(dialog().querySelector('textarea')!.value, 'Catatan kedatangan yang belum disimpan.');
    assert.equal(dialog().querySelector<HTMLInputElement>('input')!.checked, true);
  } finally { await view.cleanup(); }
});

test('decision save holds the dialog while loading and retains input, error focus, and version for retry', async () => {
  const calls: unknown[][] = [];
  // The application's ES2022 library target does not expose Promise.withResolvers.
  let rejectSave!: (error: Error) => void;
  const pendingSave = new Promise<void>((_resolve, reject) => { rejectSave = reject; });
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry }, onDecide: (...args) => { calls.push(args); return calls.length === 1 ? pendingSave : undefined; } });
  try {
    await click(button('Catat keputusan UT', view.container));
    await setDecision('returned');
    await setNote('Armada dikembalikan karena jadwal muat dibatalkan.');
    await confirm();
    await submit();
    assert.equal(button('Menyimpan...').disabled, true);
    assert.equal(button('Batal').disabled, true);
    assert.equal(dialog().querySelector('textarea')!.disabled, true);
    await escape();
    assert.ok(dialog());
    await act(async () => { rejectSave(new Error('Konflik penyimpanan lokal.')); });
    assert.match(dialog().textContent!, /Konflik penyimpanan lokal/);
    assert.equal(document.activeElement?.getAttribute('role'), 'alert');
    assert.equal(dialog().querySelector('select')!.value, 'returned');
    assert.equal(dialog().querySelector('textarea')!.value, 'Armada dikembalikan karena jadwal muat dibatalkan.');
    assert.equal(dialog().querySelector<HTMLInputElement>('input')!.checked, true);
    await submit();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally { await view.cleanup(); }
});

test('dirty cancel and Escape require discard confirmation and never save', async () => {
  const view = await mount();
  try {
    const trigger = button('Konfirmasi masuk UT', view.container);
    await click(trigger);
    await setNote('Catatan belum disimpan.');
    await click(button('Batal'));
    assert.match(document.body.textContent!, /Tinggalkan perubahan yang belum disimpan/);
    await click(button('Tetap mengisi'));
    assert.equal(dialog().querySelector('textarea')!.value, 'Catatan belum disimpan.');
    await escape();
    assert.match(document.body.textContent!, /Tinggalkan perubahan yang belum disimpan/);
    await click(button('Tinggalkan halaman'));
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.activeElement === trigger, true, 'Focus returns to the decision trigger');
  } finally { await view.cleanup(); }
});

test('dirty UT decision blocks route navigation until the user chooses to discard', async () => {
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry } });
  try {
    await click(button('Catat keputusan UT', view.container));
    await setDecision('returned');
    await act(async () => { void view.router.navigate('/other'); });
    assert.equal(view.router.state.location.pathname, '/');
    assert.match(document.body.textContent!, /Tinggalkan perubahan yang belum disimpan/);
    await click(button('Tetap mengisi'));
    assert.equal(dialog().querySelector('select')!.value, 'returned');
    await act(async () => { void view.router.navigate('/other'); });
    await click(button('Tinggalkan halaman'));
    assert.equal(view.router.state.location.pathname, '/other');
  } finally { await view.cleanup(); }
});

test('Escape closes a clean decision dialog without saving and restores focus', async () => {
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry, utDecision: decision } });
  try {
    const trigger = button('Perbarui keputusan UT', view.container);
    await click(trigger);
    assert.equal(dialog().querySelector('select')!.value, 'allowed');
    await escape();
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.activeElement === trigger, true, 'Focus returns to the decision trigger');
  } finally { await view.cleanup(); }
});

test('stale decision blocks saving without clearing the chosen decision or reason', async () => {
  const view = await mount({ permit: { ...issuedPermit(), utEntry: entry } });
  try {
    await click(button('Catat keputusan UT', view.container));
    await setDecision('returned');
    await setNote('Area muat belum dapat digunakan.');
    await confirm();
    await view.update({ permit: { ...view.props.permit, utDecision: decision, updatedAt: '2026-11-27T12:00:00.000Z' } });
    assert.equal(button('Simpan keputusan UT').disabled, true);
    await submit();
    assert.match(dialog().textContent!, /Data berubah sejak formulir dibuka/);
    assert.equal(dialog().querySelector('select')!.value, 'returned');
    assert.equal(dialog().querySelector('textarea')!.value, 'Area muat belum dapat digunakan.');
    assert.equal(dialog().querySelector<HTMLInputElement>('input')!.checked, true);
  } finally { await view.cleanup(); }
});
