import { useSearchParams } from 'react-router-dom';
import { PortalLink } from '../components/PortalLink';
import StatusBadge from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { formatDate } from '../lib/workflow';
import { useApp } from '../store';
import { STATUS_LABELS } from '../types';
import './vendor-submissions.css';
import PermitValidity from '../components/PermitValidity';
import { useAuth } from '../auth';
import { useDirectory } from '../directory';
import { PERMIT_PAGE_SIZES, readPermitQuery, resetPermitQuery, selectPermitRows, updatePermitQuery, type PermitQuery } from '../lib/permitTable';

export default function VendorSubmissionsPage() {
  const { permits } = useApp();
  const { account } = useAuth();
  const { organizations } = useDirectory();
  const organization = organizations.find(item => item.id === account?.organizationId);
  const [params, setParams] = useSearchParams();
  const query = readPermitQuery(params);
  const { q: search, status, yard, validity: validityFilter, sort, order, pageSize } = query;
  const { matching: filtered, pages, page, rows } = selectPermitRows(permits, { ...query, ut: '' });
  const hasFilters = Boolean(search || status || yard || validityFilter || sort !== 'date' || order !== 'desc' || pageSize !== 6);

  function update(patch: Partial<PermitQuery>) {
    setParams(previous => updatePermitQuery(previous, patch));
  }

  function reset() {
    setParams(previous => resetPermitQuery(previous));
  }

  return <div className="vendor-submissions">
    <header className="vendor-submissions__heading">
      <div>
        <p className="vendor-submissions__kicker">Ruang pengajuan</p>
        <h1>Pengajuan armada</h1>
        <p>Lanjutkan draft, perbaiki pengajuan, atau periksa hasil review armada.</p>
      </div>
      <Button asChild className="vendor-submissions__primary"><PortalLink to="/pengajuan/baru">Buat pengajuan</PortalLink></Button>
    </header>

    <p className="vendor-submissions__demo"><strong>Organisasi: {organization?.name ?? 'Belum ditetapkan'}.</strong> Server hanya menyediakan pengajuan organisasi akun ini. Data tersimpan pada komputer yang menjalankan backend lokal.</p>

    <section className="vendor-submissions__workspace" aria-label="Daftar pengajuan armada">
      <div className="vendor-submissions__filters">
        <label className="vendor-submissions__search" htmlFor="vendor-submission-search">Cari pengajuan
          <input id="vendor-submission-search" type="search" value={search} placeholder="Nomor, plat, vendor, PIC, atau yard" onChange={event => update({ q: event.target.value })} />
        </label>
        <label htmlFor="vendor-submission-status">Status
          <select id="vendor-submission-status" value={status} onChange={event => update({ status: event.target.value })}>
            <option value="">Semua status</option>
            <option value="waiting_safety">Menunggu pemeriksaan</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label htmlFor="vendor-submission-yard">Area yard
          <select id="vendor-submission-yard" value={yard} onChange={event => update({ yard: event.target.value })}>
            <option value="">Semua area</option>
            {[...new Set(permits.map(permit => permit.yard))].filter(Boolean).sort().map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label htmlFor="vendor-submission-validity">Status masa berlaku
          <select id="vendor-submission-validity" value={validityFilter} onChange={event => update({ validity: event.target.value })}>
            <option value="">Semua masa berlaku</option><option value="active">Aktif</option><option value="expiring">Segera berakhir (≤7 hari)</option><option value="expired">Kedaluwarsa</option><option value="revoked">Dicabut</option><option value="unknown">Tidak diketahui</option>
          </select>
        </label>
        <label htmlFor="vendor-submission-sort">Urutkan menurut
          <select id="vendor-submission-sort" value={sort} onChange={event => update({ sort: event.target.value as PermitQuery['sort'] })}>
            <option value="date">Tanggal dibuat</option>
            <option value="number">Nomor pengajuan</option>
            <option value="vendor">Vendor</option>
          </select>
        </label>
        <label htmlFor="vendor-submission-order">Arah urutan
          <select id="vendor-submission-order" value={order} onChange={event => update({ order: event.target.value as PermitQuery['order'] })}>
            <option value="desc">Menurun (Z–A / terbaru)</option>
            <option value="asc">Menaik (A–Z / terlama)</option>
          </select>
        </label>
        <Button type="button" variant="outline" onClick={reset} disabled={!hasFilters && page === 1}>Reset</Button>
      </div>

      <div className="vendor-submissions__results" role="status" aria-live="polite" aria-atomic="true">
        {filtered.length ? `Menampilkan ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filtered.length)} dari ${filtered.length} pengajuan` : 'Tidak ada pengajuan yang ditampilkan'}
      </div>

      {rows.length > 0 ? <ul className="vendor-submissions__list">
        {rows.map(permit => {
          const editable = permit.status === 'draft' || permit.status === 'revision';
          return <li key={permit.id} className="vendor-submissions__row">
            <article aria-labelledby={`vendor-submission-${permit.id}`}>
              <div className="vendor-submissions__identity">
                <div>
                  <p className="vendor-submissions__number">{permit.number}</p>
                  <h2 id={`vendor-submission-${permit.id}`}>{permit.plate || 'Plat belum diisi'}</h2>
                  <p>{(permit.fleetType === 'Lainnya' ? permit.otherType : permit.fleetType) || 'Tipe armada belum diisi'}</p>
                </div>
                <div className="flex flex-col items-start gap-2"><StatusBadge status={permit.status} />{permit.status === 'issued' && <PermitValidity permit={permit} compact/>}</div>
              </div>
              <dl className="vendor-submissions__metadata">
                <div><dt>Vendor</dt><dd>{permit.vendor || 'Belum diisi'}</dd></div>
                <div><dt>PIC</dt><dd>{permit.pic || 'Belum diisi'}</dd></div>
                <div><dt>Area yard</dt><dd>{permit.yard || 'Belum diisi'}</dd></div>
                <div><dt>Dibuat</dt><dd><time dateTime={permit.createdAt}>{formatDate(permit.createdAt)}</time></dd></div>
              </dl>
              {permit.status === 'revision' && <div className="vendor-submissions__revision"><strong>Catatan revisi</strong><p>{permit.revisionReason || 'Buka detail pengajuan untuk melihat hasil pemeriksaan sebelum memperbaiki data.'}</p></div>}
              {permit.renewalOf && <p className="muted text-sm">Perpanjangan dari {permits.find(item => item.id === permit.renewalOf)?.number ?? permit.renewalOf}</p>}
              <div className="vendor-submissions__actions">
                {editable && <Button asChild className="vendor-submissions__primary"><PortalLink to={`/pengajuan/${permit.id}/edit`} aria-label={`${permit.status === 'revision' ? 'Perbaiki pengajuan' : 'Lanjutkan draft'} ${permit.number}`}>{permit.status === 'revision' ? 'Perbaiki pengajuan' : 'Lanjutkan draft'}</PortalLink></Button>}
                <Button asChild variant="outline"><PortalLink to={`/pengajuan/${permit.id}`} aria-label={`Lihat detail ${permit.number}`}>Lihat detail</PortalLink></Button>
                {permit.status === 'issued' && <Button asChild className="vendor-submissions__primary"><PortalLink to={`/permit/${permit.id}`} aria-label={`Lihat permit ${permit.number}`}>Lihat permit</PortalLink></Button>}
              </div>
            </article>
          </li>;
        })}
      </ul> : <div className="vendor-submissions__empty">
        <h2>{permits.length ? 'Tidak ada pengajuan yang cocok' : 'Belum ada pengajuan armada'}</h2>
        <p>{permits.length ? 'Coba kata kunci lain atau reset filter untuk melihat seluruh pengajuan.' : 'Buat pengajuan untuk mulai melengkapi data armada, dokumen, dan checklist.'}</p>
        {permits.length ? <Button type="button" variant="outline" onClick={reset}>Reset pencarian dan filter</Button> : <Button asChild className="vendor-submissions__primary"><PortalLink to="/pengajuan/baru">Buat pengajuan</PortalLink></Button>}
      </div>}

      <nav className="vendor-submissions__pagination" aria-label="Halaman pengajuan">
        <label htmlFor="vendor-submission-size">Per halaman
          <select id="vendor-submission-size" value={pageSize} onChange={event => update({ pageSize: Number(event.target.value) })}>{PERMIT_PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}</select>
        </label>
        <div>
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>Sebelumnya</Button>
          <span>Halaman {page} dari {pages}</span>
          <Button type="button" variant="outline" disabled={page >= pages} onClick={() => update({ page: page + 1 })}>Berikutnya</Button>
        </div>
      </nav>
    </section>
  </div>;
}
