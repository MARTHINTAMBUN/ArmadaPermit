import { dom } from '../test/dom';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { Permit } from '../types';
import PermitTable from './PermitTable';

after(() => dom.window.close());

const permits: Permit[] = Array.from({ length: 15 }, (_, index) => ({
  id: `permit-${index + 1}`, number: `ARM-${String(index + 1).padStart(2, '0')}`, yard: index < 14 ? 'Cakung' : 'Sangatta', vendor: `PT Armada ${index % 2 ? 'B' : 'A'}`, pic: 'PIC', plate: `B ${index + 1}`, fleetType: 'Trailer', otherType: '', email: '', phone: '', createdAt: `2026-11-${String(index + 1).padStart(2, '0')}T00:00:00Z`, updatedAt: '', status: index % 2 ? 'safety_review' : 'submitted', checklist: {}, history: [],
}));

async function mount(url: string, compact = false) {
  const router = createMemoryRouter([{ path: '*', element: <PermitTable permits={permits} compact={compact}/> }], { initialEntries: [url], future: { v7_relativeSplatPath: true } });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(<RouterProvider router={router} future={{ v7_startTransition: true }}/>); });
  return {
    container, router,
    async cleanup() { await act(async () => { root.unmount(); }); router.dispose(); container.remove(); },
  };
}
function numbers(container: HTMLElement) {
  return Array.from(container.querySelectorAll('.submission-link'), link => link.textContent);
}
function control(container: HTMLElement, label: string): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  assert.ok(button, `Missing ${label}`);
  return button;
}
async function select(container: HTMLElement, index: number, value: string) {
  const target = container.querySelectorAll('select')[index];
  assert.ok(target);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!.call(target, value);
    target.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
}

test('URL restores filters and page, sorting updates accessible state, and Back/Forward restore the exact view', async () => {
  const url = '/portal/pengajuan?source=dashboard&q=armada&status=waiting_safety&yard=Cakung&sort=number&order=asc&page=2&pageSize=6';
  const view = await mount(url);
  let refreshedUrl = '';
  try {
    assert.equal(view.container.querySelector('input')!.value, 'armada');
    assert.deepEqual(numbers(view.container), ['ARM-07', 'ARM-08', 'ARM-09', 'ARM-10', 'ARM-11', 'ARM-12']);
    assert.equal(view.container.querySelector('th[aria-sort]')!.getAttribute('aria-sort'), 'ascending');
    assert.ok(view.container.querySelector('caption')!.textContent!.includes('14 pengajuan'));
    const region = view.container.querySelector<HTMLElement>('[role="region"]')!;
    assert.equal(region.tabIndex, 0);
    assert.ok(document.getElementById(region.getAttribute('aria-describedby')!));
    await act(async () => { control(view.container, 'Nomor pengajuan: urutkan menurun').click(); });
    assert.equal(view.container.querySelector('th[aria-sort]')!.getAttribute('aria-sort'), 'descending');
    assert.deepEqual(numbers(view.container), ['ARM-14', 'ARM-13', 'ARM-12', 'ARM-11', 'ARM-10', 'ARM-09']);
    const params = new URLSearchParams(view.router.state.location.search);
    assert.equal(params.get('source'), 'dashboard');
    assert.equal(params.get('page'), null);
    assert.equal(params.get('q'), 'armada');
    await act(async () => { await view.router.navigate(-1); });
    assert.deepEqual(numbers(view.container), ['ARM-07', 'ARM-08', 'ARM-09', 'ARM-10', 'ARM-11', 'ARM-12']);
    assert.equal(view.container.querySelector('th[aria-sort]')!.getAttribute('aria-sort'), 'ascending');
    await act(async () => { await view.router.navigate(1); });
    assert.equal(view.container.querySelector('th[aria-sort]')!.getAttribute('aria-sort'), 'descending');
    refreshedUrl = view.router.state.location.pathname + view.router.state.location.search;
  } finally { await view.cleanup(); }
  const refreshed = await mount(refreshedUrl);
  try {
    assert.deepEqual(numbers(refreshed.container), ['ARM-14', 'ARM-13', 'ARM-12', 'ARM-11', 'ARM-10', 'ARM-09']);
    assert.equal(refreshed.container.querySelector('input')!.value, 'armada');
    assert.equal(refreshed.container.querySelector('th[aria-sort]')!.getAttribute('aria-sort'), 'descending');
  } finally { await refreshed.cleanup(); }
});

test('changing filters and page size updates the URL and reset retains unrelated parameters', async () => {
  const view = await mount('/portal/pengajuan?source=dashboard&page=2&sort=number&order=asc');
  try {
    await select(view.container, 0, 'submitted');
    assert.deepEqual(numbers(view.container), ['ARM-01', 'ARM-03', 'ARM-05', 'ARM-07', 'ARM-09', 'ARM-11']);
    assert.equal(new URLSearchParams(view.router.state.location.search).get('page'), null);
    await select(view.container, 1, 'Sangatta');
    assert.deepEqual(numbers(view.container), ['ARM-15']);
    await select(view.container, 2, 'active');
    assert.deepEqual(numbers(view.container), []);
    assert.match(view.container.textContent!, /Tidak ada pengajuan ditemukan/);
    await select(view.container, 4, '24');
    assert.equal(new URLSearchParams(view.router.state.location.search).get('pageSize'), '24');
    await act(async () => { control(view.container, 'Reset filter').click(); });
    assert.equal(view.router.state.location.search, '?source=dashboard');
    assert.deepEqual(numbers(view.container), ['ARM-15', 'ARM-14', 'ARM-13', 'ARM-12', 'ARM-11', 'ARM-10']);
    await act(async () => { control(view.container, 'Halaman berikutnya').click(); });
    assert.equal(new URLSearchParams(view.router.state.location.search).get('page'), '2');
    assert.deepEqual(numbers(view.container), ['ARM-09', 'ARM-08', 'ARM-07', 'ARM-06', 'ARM-05', 'ARM-04']);
  } finally { await view.cleanup(); }
});

test('compact dashboard table ignores list query state and sorting never writes to its URL', async () => {
  const url = '/portal?status=issued&q=absent&yard=absent&sort=vendor&order=asc&page=99';
  const view = await mount(url, true);
  try {
    assert.deepEqual(numbers(view.container), ['ARM-15', 'ARM-14', 'ARM-13', 'ARM-12', 'ARM-11']);
    assert.equal(view.container.querySelector('input'), null);
    await act(async () => { control(view.container, 'Vendor / PIC: urutkan menaik').click(); });
    assert.deepEqual(numbers(view.container), ['ARM-01', 'ARM-03', 'ARM-05', 'ARM-07', 'ARM-09']);
    assert.equal(view.router.state.location.pathname + view.router.state.location.search, url);
    assert.equal(view.container.querySelector('a.submission-link')!.getAttribute('href'), '/portal/pengajuan/permit-1');
  } finally { await view.cleanup(); }
});

test('typing a search persists it, resets the page, and browser Back restores the prior search and page', async () => {
  const view = await mount('/portal/pengajuan?source=dashboard&page=2');
  try {
    const input = view.container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'ARM-03');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    assert.deepEqual(numbers(view.container), ['ARM-03']);
    const params = new URLSearchParams(view.router.state.location.search);
    assert.equal(params.get('q'), 'ARM-03');
    assert.equal(params.get('source'), 'dashboard');
    assert.equal(params.has('page'), false);
    await act(async () => { await view.router.navigate(-1); });
    assert.equal(view.container.querySelector('input')!.value, '');
    assert.deepEqual(numbers(view.container), ['ARM-09', 'ARM-08', 'ARM-07', 'ARM-06', 'ARM-05', 'ARM-04']);
  } finally { await view.cleanup(); }
});
