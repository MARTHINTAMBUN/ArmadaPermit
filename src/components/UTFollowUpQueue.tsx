import { PortalLink as Link } from './PortalLink';
import type { Permit } from '../types';
import { formatDate } from '../lib/workflow';
import { pendingUTStage, type PendingUTStage } from '../lib/utFollowUp';

interface Props {
  permits: Permit[];
}

interface QueueRow {
  permit: Permit;
  stage: PendingUTStage;
}

const STAGE_ORDER: Record<PendingUTStage['state'], number> = { awaiting_decision: 0, awaiting_entry: 1 };

export default function UTFollowUpQueue({ permits }: Props) {
  const rows: QueueRow[] = [];
  for (const permit of permits) {
    const stage = pendingUTStage(permit);
    if (stage) rows.push({ permit, stage });
  }
  rows.sort((a, b) => STAGE_ORDER[a.stage.state] - STAGE_ORDER[b.stage.state]
    || (a.stage.since ?? '').localeCompare(b.stage.since ?? '') || a.permit.id.localeCompare(b.permit.id));

  return <section className="panel ut-queue" aria-labelledby="ut-queue-title">
    <div className="panel-header">
      <div>
        <h2 id="ut-queue-title">Tindak lanjut angkat unit</h2>
        <p className="muted text-sm">Permit terbit hanya mengizinkan masuk UT. Kedatangan dan keputusan memuat dicatat terpisah.</p>
      </div>
      {rows.length > 0 && <span className="ut-queue-count">{rows.length} menunggu</span>}
    </div>
    <div className="panel-body ut-queue-body">
      {rows.length ? <>
        <ul className="ut-queue-list">
          {rows.map(({ permit, stage }) => <li key={permit.id}>
            <div className="ut-queue-identity">
              <strong>{permit.number} · {permit.plate}</strong>
              <span className="muted">{permit.vendor || 'Vendor belum diisi'} · {permit.yard}</span>
            </div>
            <p className="ut-queue-stage">
              <strong>{stage.label}</strong>
              {stage.since && <span className="muted"> · {stage.state === 'awaiting_decision' ? 'Masuk UT dicatat ' : 'Terbit '}{formatDate(stage.since)}</span>}
            </p>
            <Link className="text-link" to={`/pengajuan/${encodeURIComponent(permit.id)}#operasional-ut`} aria-label={`Buka tindak lanjut UT ${permit.number}`}>
              Buka tindak lanjut UT
            </Link>
          </li>)}
        </ul>
        <p className="muted ut-queue-note">Tugas baru dapat diselesaikan setelah armada tiba dan keputusan tersimpan. Status baca notifikasi bukan bukti kedatangan.</p>
      </> : <div className="ut-queue-empty">
        <div>
          <h3>Tidak ada tindak lanjut tertunda</h3>
          <p className="muted">Tidak ada konfirmasi kedatangan atau keputusan UT yang menunggu pencatatan. Permit yang tidak berlaku tidak dapat digunakan untuk konfirmasi masuk baru.</p>
        </div>
        <Link className="text-link" to="/permit">Lihat permit terbit</Link>
      </div>}
    </div>
  </section>;
}
