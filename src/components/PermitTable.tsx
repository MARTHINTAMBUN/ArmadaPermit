import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownUp, ChevronLeft, ChevronRight, Search, Eye, RotateCcw } from 'lucide-react';
import { PortalLink as Link } from './PortalLink';
import { STATUS_LABELS, type Permit, type Status } from '../types';
import { formatDate } from '../lib/workflow';
import StatusBadge from './StatusBadge';
import { Button } from './ui/button';
import PermitValidity from './PermitValidity';
import { PERMIT_PAGE_SIZES, readPermitQuery, resetPermitQuery, selectPermitRows, updatePermitQuery, type PermitQuery, type PermitSort, type UTOperationalFilter } from '../lib/permitTable';
import { utFollowUp } from '../lib/utFollowUp';
interface Props { permits: Permit[]; compact?: boolean; initialStatus?: string; permitMode?: boolean }
export default function PermitTable({ permits, compact = false, initialStatus = '', permitMode = false }: Props) {
  const [params, setParams] = useSearchParams();
  const [compactQuery, setCompactQuery] = useState(() => readPermitQuery(new URLSearchParams({ status: initialStatus })));
  const hintId = useId();
  const query = compact ? compactQuery : readPermitQuery(params);
  const { q: search, status, yard, validity: validityFilter, ut: utFilter, pageSize, sort, order } = query;
  const { matching: sorted, pages, page: currentPage, rows: pagedRows } = selectPermitRows(permits, query);
  const rows = compact ? sorted.slice(0, 5) : pagedRows;
  function update(patch: Partial<PermitQuery>) {
    if (compact) setCompactQuery(previous => ({ ...previous, ...patch, page: 1 }));
    else setParams(previous => updatePermitQuery(previous, patch));
  }
  function reset() {
    if (compact) setCompactQuery(readPermitQuery(new URLSearchParams()));
    else setParams(previous => resetPermitQuery(previous));
  }
  function toggleSort(column: PermitSort) {
    update({ sort: column, order: sort === column && order === 'asc' ? 'desc' : 'asc' });
  }
  const sortState = (column: PermitSort) => sort === column ? order === 'asc' ? 'ascending' as const : 'descending' as const : undefined;
  const sortLabel = (column: PermitSort, label: string) => `${label}: urutkan ${sort === column && order === 'asc' ? 'menurun' : 'menaik'}`;
  return <div className="panel permit-table">
    {!compact && <div className="table-filters">
      <label className="filter-field flex-1"><span>Cari pengajuan</span><span className="search-field"><Search size={18} aria-hidden="true"/><input type="search" placeholder="Cari nomor, vendor, PIC, atau plat..." value={search} onChange={event => update({ q: event.target.value })}/></span></label>
      <label className="filter-field"><span>Status</span><select value={status} onChange={event => update({ status: event.target.value })}><option value="">Semua status</option>{!permitMode && <option value="waiting_safety">Menunggu pemeriksaan</option>}{Object.entries(STATUS_LABELS).filter(([key]) => !permitMode || key === 'issued').map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="filter-field"><span>Area yard</span><select value={yard} onChange={event => update({ yard: event.target.value })}><option value="">Semua area</option>{[...new Set(permits.map(permit => permit.yard))].filter(Boolean).sort().map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="filter-field"><span>Status masa berlaku</span><select value={validityFilter} onChange={event => update({ validity: event.target.value })}><option value="">Semua masa berlaku</option><option value="active">Aktif</option><option value="expiring">Segera berakhir (≤7 hari)</option><option value="expired">Kedaluwarsa</option><option value="revoked">Dicabut</option><option value="unknown">Tidak diketahui</option></select></label>
      <label className="filter-field"><span>Tahap angkat unit</span><select value={utFilter} onChange={event => update({ ut: event.target.value as UTOperationalFilter })}><option value="">Semua tahap</option><option value="awaiting_entry">Menunggu kedatangan</option><option value="awaiting_decision">Menunggu keputusan</option><option value="decided">Keputusan tersimpan</option></select></label>
      <Button variant="outline" size="icon" onClick={reset} title="Reset filter" aria-label="Reset filter"><RotateCcw size={17}/></Button>
    </div>}
    <p id={hintId} className="muted px-5 py-2 text-xs">Geser tabel ke samping untuk melihat semua kolom. Dengan keyboard, fokuskan area tabel lalu gunakan tombol panah kiri atau kanan.</p>
    <div className="table-wrap max-w-full min-w-0" role="region" aria-label={compact ? 'Pengajuan terbaru' : permitMode ? 'Daftar permit terbit' : 'Daftar pengajuan armada'} aria-describedby={hintId} tabIndex={0}>
      <table className="data-table">
        <caption className="sr-only">{compact ? 'Hingga lima pengajuan terbaru sesuai urutan tabel' : `${permitMode ? 'Permit terbit' : 'Pengajuan armada'}: halaman ${currentPage} dari ${pages}, ${sorted.length} pengajuan cocok dengan pencarian dan filter.`}</caption>
        <thead><tr>
          <th scope="col" aria-sort={sortState('number')}><button type="button" className="sort-button min-h-[44px]" onClick={() => toggleSort('number')} aria-label={sortLabel('number', 'Nomor pengajuan')}>Nomor pengajuan <ArrowDownUp size={13} aria-hidden="true"/></button></th>
          <th scope="col">Area yard</th>
          <th scope="col" aria-sort={sortState('vendor')}><button type="button" className="sort-button min-h-[44px]" onClick={() => toggleSort('vendor')} aria-label={sortLabel('vendor', 'Vendor / PIC')}>Vendor / PIC <ArrowDownUp size={13} aria-hidden="true"/></button></th>
          <th scope="col">Armada</th>
          <th scope="col" aria-sort={sortState('date')}><button type="button" className="sort-button min-h-[44px]" onClick={() => toggleSort('date')} aria-label={sortLabel('date', 'Tanggal')}>Tanggal <ArrowDownUp size={13} aria-hidden="true"/></button></th>
          <th scope="col">Status</th><th scope="col">Tahap angkat unit</th><th scope="col" className="text-right">Aksi</th>
        </tr></thead>
        <tbody>{rows.map(permit => {
          const stage = utFollowUp(permit);
          const pending = stage?.state === 'awaiting_entry' || stage?.state === 'awaiting_decision';
          return <tr key={permit.id}><td><Link className="submission-link" to={`/pengajuan/${permit.id}`}>{permit.number}</Link>{permitMode && <small className="muted block">{permit.permitNumber || 'Belum diterbitkan'}</small>}</td><td><span className="yard-cell">{permit.yard}</span></td><td><strong className="vendor-name">{permit.vendor || 'Vendor belum diisi'}</strong><small className="muted block">{permit.pic || 'PIC belum diisi'}</small></td><td><strong className="plate-number">{permit.plate || 'Belum diisi'}</strong><small className="muted block">{permit.fleetType === 'Lainnya' ? permit.otherType : permit.fleetType || 'Belum diisi'}</small></td><td className="date-cell">{formatDate(permit.createdAt).split(' pukul')[0]}</td><td><div className="flex flex-col gap-2"><StatusBadge status={permit.status as Status}/>{permit.status === 'issued' && <PermitValidity permit={permit} compact/>}</div></td><td className="ut-stage-cell">{stage ? <span className={pending ? 'ut-stage ut-stage-pending' : 'ut-stage'}>{stage.label}</span> : <span className="muted">Belum terbit</span>}</td><td className="text-right"><Button asChild variant="ghost" size="icon"><Link to={permitMode ? `/permit/${permit.id}` : `/pengajuan/${permit.id}`} aria-label={`Lihat ${permit.number}`}><Eye size={18}/></Link></Button></td></tr>;
        })}</tbody>
      </table>
    </div>
    {!rows.length && <div className="empty-state"><Search size={30}/><h3>Tidak ada pengajuan ditemukan</h3><p>Gunakan kata kunci atau filter lain.</p><Button variant="outline" onClick={reset}>Reset pencarian</Button></div>}
    {!compact && <div className="table-pagination"><p className="muted" role="status" aria-live="polite">{sorted.length ? `Menampilkan ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, sorted.length)} dari ${sorted.length} pengajuan` : 'Belum ada pengajuan'}</p><div><label className="pagination-size"><span>Baris</span><select value={pageSize} onChange={event => update({ pageSize: Number(event.target.value) })}>{PERMIT_PAGE_SIZES.map(size => <option key={size}>{size}</option>)}</select></label><Button variant="outline" size="icon" disabled={currentPage <= 1} onClick={() => update({ page: currentPage - 1 })} aria-label="Halaman sebelumnya"><ChevronLeft size={16}/></Button><span>{currentPage} / {pages}</span><Button variant="outline" size="icon" disabled={currentPage >= pages} onClick={() => update({ page: currentPage + 1 })} aria-label="Halaman berikutnya"><ChevronRight size={16}/></Button></div></div>}
  </div>;
}
