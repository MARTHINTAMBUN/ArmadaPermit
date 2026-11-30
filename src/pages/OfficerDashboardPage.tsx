import { useState } from 'react';
import { useApp } from '../store';
import { PortalLink as Link } from '../components/PortalLink';
import { Button } from '../components/ui/button';
import StatusBadge from '../components/StatusBadge';
import UTFollowUpQueue from '../components/UTFollowUpQueue';

type ReviewStage = 'all' | 'submitted' | 'safety_review';

export default function OfficerDashboardPage() {
  const { permits } = useApp();
  const [stage, setStage] = useState<ReviewStage>('all');
  const queue = permits.filter(permit => permit.status === 'submitted' || permit.status === 'safety_review')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  const filtered = stage === 'all' ? queue : queue.filter(permit => permit.status === stage);
  const visible = filtered.slice(0, 6);
  const reviewPath = `/review/safety${stage === 'all' ? '' : `?status=${stage}`}`;

  return <div className="stack officer-dashboard">
    <div className="page-heading">
      <div>
        <h1>Dashboard operasional</h1>
        <p className="page-description">Ruang kerja bersama Safety dan Pre-Delivery: periksa pengajuan, konfirmasikan kedatangan armada, lalu catat keputusan angkat unit.</p>
      </div>
      <Button asChild variant="outline"><Link to="/permit">Lihat permit terbit</Link></Button>
    </div>
    <section className="panel officer-review" aria-labelledby="officer-review-title">
      <div className="panel-header">
        <div>
          <h2 id="officer-review-title">Pengajuan perlu diperiksa</h2>
          <p className="muted text-sm">Antrean bersama, bukan penugasan per akun. Satu petugas cukup menyimpan keputusan akhir.</p>
        </div>
        <Link className="text-link" to={reviewPath}>Buka antrean lengkap</Link>
      </div>
      <div className="panel-body">
        <div className="officer-review-toolbar">
          <label className="filter-field" htmlFor="officer-review-stage">
            <span>Tahap pemeriksaan</span>
            <select id="officer-review-stage" value={stage} onChange={event => setStage(event.target.value as ReviewStage)}>
              <option value="all">Semua pemeriksaan ({queue.length})</option>
              <option value="submitted">Baru diajukan ({queue.filter(permit => permit.status === 'submitted').length})</option>
              <option value="safety_review">Review berlangsung ({queue.filter(permit => permit.status === 'safety_review').length})</option>
            </select>
          </label>
          <p className="muted" role="status">{filtered.length ? `${visible.length} dari ${filtered.length} pengajuan. Diurutkan dari tanggal dibuat paling awal.` : 'Tidak ada pengajuan pada tahap ini.'}</p>
        </div>
        {visible.length ? <ul className="officer-review-list">
          {visible.map(permit => <li key={permit.id}>
            <div className="officer-review-identity">
              <strong>{permit.number} · {permit.plate}</strong>
              <p className="muted">{permit.vendor} · {permit.yard}</p>
            </div>
            <StatusBadge status={permit.status}/>
            <Link className="text-link" to={`/review/safety/${encodeURIComponent(permit.id)}`} aria-label={`Buka pemeriksaan ${permit.number}`}>Buka pemeriksaan</Link>
          </li>)}
        </ul> : <div className="officer-review-empty">
          <h3>{queue.length ? 'Tidak ada pengajuan sesuai filter' : 'Antrean pemeriksaan kosong'}</h3>
          <p className="muted">{queue.length ? 'Pilih semua pemeriksaan untuk melihat tahap lain.' : 'Pengajuan baru akan tampil setelah vendor mengirimkannya. Tindak lanjut permit yang sudah terbit tersedia di bawah.'}</p>
          {stage !== 'all' && <Button type="button" variant="outline" onClick={() => setStage('all')}>Tampilkan semua pemeriksaan</Button>}
        </div>}
      </div>
    </section>
    <UTFollowUpQueue permits={permits}/>
  </div>;
}
