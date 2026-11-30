import { STATUS_LABELS, type Permit } from '../types';
import { permitValidity } from './validity';
import { pendingUTStage } from './utFollowUp';

export const PERMIT_PAGE_SIZES = [6, 12, 24];
export type PermitSort = 'date' | 'number' | 'vendor';
export type UTOperationalFilter = '' | 'awaiting_entry' | 'awaiting_decision' | 'decided';
export interface PermitQuery {
  q: string;
  status: string;
  yard: string;
  validity: string;
  ut: UTOperationalFilter;
  sort: PermitSort;
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

const DEFAULT_QUERY: PermitQuery = { q: '', status: '', yard: '', validity: '', ut: '', sort: 'date', order: 'desc', page: 1, pageSize: 6 };
const QUERY_KEYS = Object.keys(DEFAULT_QUERY) as (keyof PermitQuery)[];
const VALIDITY_FILTERS = ['active', 'expiring', 'expired', 'revoked', 'unknown'];
const UT_FILTERS: UTOperationalFilter[] = ['awaiting_entry', 'awaiting_decision', 'decided'];

export function readPermitQuery(params: URLSearchParams): PermitQuery {
  const status = params.get('status') || '';
  const validity = params.get('validity') || '';
  const sort = params.get('sort');
  const rawPage = params.get('page') || '';
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const pageSize = Number(params.get('pageSize'));
  const ut = params.get('ut') || '';
  return {
    q: params.get('q') || '',
    status: status === 'waiting_safety' || Object.prototype.hasOwnProperty.call(STATUS_LABELS, status) ? status : '',
    yard: params.get('yard') || '',
    validity: VALIDITY_FILTERS.includes(validity) ? validity : '',
    ut: UT_FILTERS.includes(ut as UTOperationalFilter) ? ut as UTOperationalFilter : '',
    sort: sort === 'number' || sort === 'vendor' ? sort : 'date',
    order: params.get('order') === 'asc' ? 'asc' : 'desc',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: PERMIT_PAGE_SIZES.includes(pageSize) ? pageSize : 6,
  };
}

export function updatePermitQuery(params: URLSearchParams, patch: Partial<PermitQuery>): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of QUERY_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === DEFAULT_QUERY[key]) next.delete(key);
    else next.set(key, String(value));
  }
  if (Object.keys(patch).some(key => key !== 'page')) next.delete('page');
  return next;
}

export function resetPermitQuery(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of QUERY_KEYS) next.delete(key);
  return next;
}

export function selectPermitRows(permits: Permit[], query: PermitQuery, now = new Date()) {
  const search = query.q.trim().toLocaleLowerCase('id-ID');
  const matching = permits.filter(permit => {
    const matchesStatus = !query.status || permit.status === query.status || (query.status === 'waiting_safety' && (permit.status === 'submitted' || permit.status === 'safety_review'));
    const matchesUT = !query.ut || (query.ut === 'decided'
      ? permit.status === 'issued' && Boolean(permit.utDecision)
      : pendingUTStage(permit, now)?.state === query.ut);
    return matchesUT && matchesStatus && (!query.yard || permit.yard === query.yard)
      && (!query.validity || permitValidity(permit, now).state === query.validity)
      && `${permit.number} ${permit.vendor} ${permit.plate} ${permit.pic} ${permit.yard}`.toLocaleLowerCase('id-ID').includes(search);
  }).sort((a, b) => {
    const difference = (query.sort === 'date' ? Date.parse(a.createdAt) - Date.parse(b.createdAt) : query.sort === 'number' ? a.number.localeCompare(b.number) : a.vendor.localeCompare(b.vendor))
      || a.number.localeCompare(b.number) || a.id.localeCompare(b.id);
    return query.order === 'asc' ? difference : -difference;
  });
  const pages = Math.max(1, Math.ceil(matching.length / query.pageSize));
  const page = Math.min(query.page, pages);
  return { matching, pages, page, rows: matching.slice((page - 1) * query.pageSize, page * query.pageSize) };
}

export function permitsCsv(permits: Permit[], now = new Date()): string {
  // Quote every cell and neutralize spreadsheet formulas, including leading whitespace/control characters.
  const cell = (value: string) => '"' + (/^[\s\p{Cc}]*[=+@-]/u.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  const rows = [['Nomor', 'Area yard', 'Vendor', 'PIC', 'Armada', 'Plat', 'Status pengajuan', 'Status masa berlaku', 'Berlaku sampai', 'Alasan pencabutan'], ...permits.map(item => {
    const validity = permitValidity(item, now);
    return [item.number, item.yard, item.vendor, item.pic, item.fleetType, item.plate, STATUS_LABELS[item.status], validity.label, validity.validUntil || '', item.revocationReason || ''];
  })];
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
