import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { PortalLink as Link } from '../components/PortalLink';
import { toast } from 'sonner';
import { useApp } from '../store';
import { useAuth } from '../auth';
import { CHECKLIST } from '../data/checklist';
import { buildPermitNumber, checklistSummary, formatDate, reviewIssues, submissionIssues } from '../lib/workflow';
import ChecklistEditor from '../components/ChecklistEditor';
import StatusBadge from '../components/StatusBadge';
import WorkflowStepper from '../components/WorkflowStepper';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { ROLE_LABELS, STATUS_LABELS } from '../types';
import type { Permit, Review, ReviewItem } from '../types';
import { SignatureInput, SignatureQR } from '../components/Signature';
import { useUnsavedChanges } from '../navigation';
import PermitValidity, { PermitLifecycleActions } from '../components/PermitValidity';
import { usePortalPath } from '../components/PortalLink';
import FleetOperationPanel from '../components/FleetOperationPanel';

type Decision = 'approve' | 'revision' | 'reject';
const DECISION_LABELS: Record<Decision, string> = { approve: 'Setujui & Terbitkan Permit', revision: 'Minta revisi', reject: 'Tolak pengajuan' };

function initialReview(permit: Permit, name: string): Review {
  const previous = permit.safety;
  const items = Object.fromEntries(CHECKLIST.map((item) => [item.id, {
    condition: previous?.items[item.id]?.condition ?? permit.checklist[item.id]?.condition ?? '',
    note: previous?.items[item.id]?.note ?? permit.checklist[item.id]?.note ?? '',
    checked: previous?.items[item.id]?.checked ?? false,
    exceptionAccepted: previous?.items[item.id]?.exceptionAccepted ?? false,
  } satisfies ReviewItem]));
  return {
    name,
    date: new Date().toISOString(),
    note: previous?.note ?? '',
    items,
  };
}

function ReviewResult({ review, result, vendorChecklist }: { review?: Review; result: string; vendorChecklist: Permit['checklist'] }) {
  return (
    <section className="panel">
      <div className="panel-header"><h2 className="section-title">Hasil review Safety / Pre-Delivery</h2></div>
      <div className="panel-body stack">
        {!review ? <p className="muted">Belum ada hasil pemeriksaan pada siklus pengajuan ini.</p> : <>
          <dl className="info-list">
            <div><dt>Pemeriksa tercatat</dt><dd>{review.name || 'Tidak tercatat'}</dd></div>
            <div><dt>Tanggal pemeriksaan</dt><dd>{formatDate(review.date)}</dd></div>
            <div><dt>Hasil</dt><dd>{result}</dd></div>
            <div><dt>Catatan pemeriksa</dt><dd className="whitespace-pre-wrap break-words">{review.note || 'Tidak ada catatan umum.'}</dd></div>
          </dl>
          <p className="muted">Safety dan Pre-Delivery menggunakan satu checklist dan satu keputusan. Bukti pemeriksaan dari alur lama dipertahankan di riwayat.</p>
          <details>
            <summary className="text-link cursor-pointer py-3">Hasil checklist Safety / Pre-Delivery</summary>
            <ChecklistEditor value={vendorChecklist} reviewItems={review.items} readOnly />
          </details>
        </>}
      </div>
    </section>
  );
}

export default function DetailPage() {
  const { id } = useParams();
  const { permits } = useApp();
  const { account } = useAuth();
  const location = useLocation();
  const permit = permits.find((item) => item.id === id);
  const routeRole = location.pathname.startsWith('/portal/review/safety/') ? 'safety' : undefined;

  if (!permit) return (
    <section className="panel empty-state">
      <h1>Pengajuan tidak ditemukan</h1>
      <p>Pengajuan tidak tersedia atau tidak dapat diakses oleh akun ini. Buka daftar untuk memilih pengajuan yang tersimpan.</p>
      <Button asChild variant="outline"><Link to="/pengajuan">Kembali ke daftar pengajuan</Link></Button>
    </section>
  );

  return <PermitDetail key={`${permit.id}:${account?.email}:${routeRole ?? 'detail'}`} permit={permit} routeRole={routeRole} />;
}

function PermitDetail({ permit, routeRole }: { permit: Permit; routeRole?: 'safety' }) {
  const { role, config, permits, startReview, decide, renewPermit, revokePermit, confirmUTEntry, decideUTOperation } = useApp();
  const { account } = useAuth();
  const [review, setReview] = useState(() => initialReview(permit, account?.name ?? ''));
  const initialReviewValue = useRef(JSON.stringify(review));
  const originalUpdatedAt = useRef(permit.updatedAt);
  const [completed, setCompleted] = useState(false);
  const navigate = useNavigate();
  const portalPath = usePortalPath();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [saving, setSaving] = useState(false);
  const [signatureConfirmed, setSignatureConfirmed] = useState(false);
  const [code, setCode] = useState('');
  const routeAllowed = !routeRole || routeRole === role;
  const canReview = routeAllowed && role === 'safety' && permit.status === 'safety_review';
  const canStart = routeAllowed && role === 'safety' && permit.status === 'submitted';
  const editableVendor = role === 'vendor' && (permit.status === 'draft' || permit.status === 'revision');
  const reviewChanged = JSON.stringify(review) !== initialReviewValue.current || Boolean(code) || signatureConfirmed;
  useUnsavedChanges(!completed && reviewChanged);
  const staleReview = !completed && reviewChanged && originalUpdatedAt.current !== permit.updatedAt;
  useEffect(() => {
    if (originalUpdatedAt.current === permit.updatedAt || (reviewChanged && !completed)) return;
    const next = initialReview(permit, account?.name ?? '');
    originalUpdatedAt.current = permit.updatedAt;
    initialReviewValue.current = JSON.stringify(next);
    setReview(next);
    setCode('');
    setSignatureConfirmed(false);
    setCompleted(false);
  }, [permit, permit.updatedAt, account?.name, reviewChanged, completed]);
  const approvalBlockers = canReview ? reviewIssues(permit, review) : [];
  const submitBlockers = permit.status === 'draft' || permit.status === 'revision' ? submissionIssues(permit) : [];
  const summary = checklistSummary(permit.checklist);
  const year = new Date().getFullYear();
  const sequence = permits.filter((item) => item.permitCode === code && item.issuedAt?.startsWith(String(year))).length + 1;
  let candidate = '';
  let numberError = '';
  if (code) {
    try {
      candidate = buildPermitNumber(config, code, year).replaceAll('[URUT]', String(sequence).padStart(3, '0'));
    } catch (error) {
      numberError = error instanceof Error ? error.message : 'Konfigurasi nomor tidak valid.';
    }
  }
  const duplicate = !!candidate && permits.some((item) => item.permitNumber === candidate);

  async function beginReview() {
    if (saving) return;
    setSaving(true);
    try {
      await startReview(permit.id, permit.updatedAt);
      toast.success('Review Safety / Pre-Delivery dimulai. Periksa checklist sebelum mengambil keputusan.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Review tidak dapat dimulai.');
    } finally { setSaving(false); }
  }

  function decisionBlockers(nextDecision: Decision) {
    if (!canReview) return ['Peran atau status pengajuan tidak mengizinkan keputusan ini.'];
    if (staleReview) return ['Pengajuan berubah di tab lain. Salin catatan, lalu muat ulang sebelum mengambil keputusan.'];
    const blockers: string[] = [];
    if (!review.name.trim()) blockers.push('Nama pemeriksa wajib diisi.');
    if (review.name.trim().length > 100) blockers.push('Nama pemeriksa maksimal 100 karakter.');
    if (nextDecision === 'approve') {
      if (!signatureConfirmed) blockers.push('Konfirmasi tanda tangan QR petugas dengan nama pemeriksa sebelum menyetujui.');
      if (!code || !config.codes.includes(code)) blockers.push('Pilih kode surat dari konfigurasi sebelum menyetujui dan menerbitkan.');
      if (numberError) blockers.push(numberError);
      if (duplicate) blockers.push('Nomor permit sudah digunakan. Pilih kode lain atau minta Admin memperbarui pola nomor.');
      blockers.push(...approvalBlockers);
    } else if (!review.note.trim()) blockers.push('Catatan umum wajib diisi untuk permintaan revisi atau penolakan.');
    return [...new Set(blockers)];
  }

  function requestDecision(nextDecision: Decision) {
    const blockers = decisionBlockers(nextDecision);
    if (blockers.length) {
      toast.error(blockers[0]);
      return;
    }
    setDecision(nextDecision);
  }

  async function confirmDecision() {
    if (!decision || saving) return;
    const blockers = decisionBlockers(decision);
    if (blockers.length) {
      toast.error(blockers[0]);
      setDecision(null);
      return;
    }
    setSaving(true);
    try {
      await decide(permit.id, decision, { ...review, name: review.name.trim(), note: review.note.trim(), date: new Date().toISOString() }, decision === 'approve' ? { name: review.name.trim(), confirmed: signatureConfirmed } : undefined, decision === 'approve' ? code : undefined, originalUpdatedAt.current);
      setCompleted(true);
      toast.success(decision === 'approve' ? 'Permit izin masuk UT diterbitkan. Izin memuat diputuskan terpisah setelah armada masuk.' : decision === 'revision' ? 'Pengajuan dikembalikan kepada vendor untuk revisi.' : 'Pengajuan ditolak. Keputusan tersimpan dalam riwayat.');
      setDecision(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Keputusan tidak dapat disimpan.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <header className="page-heading">
        <div>
          <Link className="text-link inline-flex min-h-11 items-center" to="/pengajuan">Kembali ke pengajuan</Link>
          <h1>{permit.number}</h1>
          <p className="page-description">{permit.vendor} · {permit.plate} · Diperbarui {formatDate(permit.updatedAt)}</p>
        </div>
        <div className="toolbar flex-wrap">
          <StatusBadge status={permit.status} />
          {editableVendor && <Button asChild><Link to={`/pengajuan/${permit.id}/edit`}>{permit.status === 'revision' ? 'Perbaiki pengajuan' : 'Lanjutkan draft'}</Link></Button>}
          {permit.status === 'issued' && <Button asChild variant="outline"><Link to={`/permit/${permit.id}`}>Lihat permit</Link></Button>}
        </div>
      </header>

      {permit.status === 'issued' && <FleetOperationPanel permit={permit} role={role} onEnter={(note, expectedUpdatedAt) => confirmUTEntry(permit.id, note, expectedUpdatedAt)} onDecide={(input, expectedUpdatedAt) => decideUTOperation(permit.id, input, expectedUpdatedAt)}/>}
      {permit.status === 'issued' && <><PermitValidity permit={permit}/><PermitLifecycleActions permit={permit} role={role} renewalDisabledReason={permits.some(item => item.renewalOf === permit.id && ['draft', 'revision', 'submitted', 'safety_review'].includes(item.status)) ? 'Masih ada pengajuan perpanjangan aktif. Lanjutkan melalui daftar pengajuan.' : undefined} onRenew={async (_id, expectedUpdatedAt) => { const draft = await renewPermit(permit.id, expectedUpdatedAt); navigate(portalPath(`/pengajuan/${draft.id}/edit`)); }} onRevoke={(_id, reason, expectedUpdatedAt) => revokePermit(permit.id, reason, expectedUpdatedAt)}/></>}
      {permit.renewalOf && <p className="alert">Pengajuan perpanjangan dari {permits.find(item => item.id === permit.renewalOf)?.number ?? permit.renewalOf}. Persetujuan baru diperlukan; masa berlaku permit lama tidak berubah.</p>}
      {staleReview && <div className="alert alert-warning" role="alert"><strong>Data pengajuan berubah sejak pemeriksaan dibuka.</strong><p>Jangan simpan keputusan lama. Salin catatan Anda, lalu muat ulang halaman untuk memeriksa status terbaru.</p><pre className="whitespace-pre-wrap break-words">{JSON.stringify({ catatan: review.note, checklist: review.items }, null, 2)}</pre></div>}
      <WorkflowStepper status={permit.status} />
      {role === 'admin' && <p className="alert" role="status">Mode monitoring Admin: identitas, dokumen, checklist, hasil pemeriksaan, dan riwayat hanya dapat dibaca. Perubahan pengajuan dan keputusan dilakukan oleh peran terkait di Portal Operasional.</p>}

      {!routeAllowed && <div className="alert alert-warning" role="status">Halaman review ini untuk {ROLE_LABELS[routeRole!]}, sedangkan peran aktif Anda {ROLE_LABELS[role]}. Data dapat dibaca, tetapi keputusan tidak dapat diubah.</div>}
      {routeAllowed && routeRole && !canStart && !canReview && <div className="alert" role="status">Pengajuan berstatus {STATUS_LABELS[permit.status]}. {permit.status === 'issued' ? 'Pemeriksaan kelayakan selesai. Permit ini untuk masuk UT, bukan langsung memuat. Lanjutkan pencatatan masuk dan keputusan operasional pada bagian Masuk UT dan keputusan operasional.' : 'Review Safety / Pre-Delivery tidak aktif pada tahap ini. Halaman ditampilkan hanya untuk dibaca.'}</div>}
      {permit.revisionReason && <div className="alert alert-warning"><strong>Catatan revisi</strong><p className="whitespace-pre-wrap break-words">{permit.revisionReason}</p></div>}
      {permit.status === 'rejected' && <div className="alert alert-error"><strong>Pengajuan ditolak.</strong> Keputusan akhir dan catatan pemeriksa dapat dilihat pada hasil review dan riwayat. Pengajuan ini tidak dapat diterbitkan.</div>}
      {canStart && <section className="panel"><div className="panel-body toolbar flex-wrap"><div className="flex-1"><h2 className="section-title">Siap diperiksa Safety / Pre-Delivery</h2><p className="muted">Akun Safety atau Pre-Delivery dapat memeriksa satu checklist dan mengambil satu keputusan akhir.</p></div><Button disabled={saving} onClick={beginReview}>{saving ? 'Menyimpan...' : 'Mulai review Safety / Pre-Delivery'}</Button></div></section>}

        <section className="panel">
          <div className="panel-header"><h2 className="section-title">Identitas armada dan vendor</h2></div>
          <div className="panel-body"><dl className="info-list">
            <div><dt>Lokasi yard</dt><dd>{permit.yard || 'Belum diisi'}</dd></div>
            <div><dt>Perusahaan vendor</dt><dd>{permit.vendor || 'Belum diisi'}</dd></div>
            <div><dt>PIC vendor</dt><dd>{permit.pic || 'Belum diisi'}</dd></div>
            <div><dt>Email</dt><dd className="break-all">{permit.email || 'Belum diisi'}</dd></div>
            <div><dt>Telepon</dt><dd>{permit.phone || 'Belum diisi'}</dd></div>
            <div><dt>Jenis armada</dt><dd>{permit.fleetType}{permit.otherType ? ` (${permit.otherType})` : ''}</dd></div>
            <div><dt>Nomor polisi</dt><dd><strong>{permit.plate || 'Belum diisi'}</strong></dd></div>
            <div><dt>Dibuat</dt><dd>{formatDate(permit.createdAt)}</dd></div>
          </dl></div>
        </section>

      {submitBlockers.length > 0 && <div className="alert alert-warning"><strong>Pengajuan belum siap dikirim</strong><ul className="list-disc pl-5">{submitBlockers.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul>{editableVendor && <Link className="text-link inline-flex min-h-11 items-center" to={`/pengajuan/${permit.id}/edit`}>Lengkapi melalui form pengajuan</Link>}</div>}

      <section className="panel"><div className="panel-header"><h2>Tanda tangan QR pengajuan</h2></div><div className="panel-body signature-grid">
        <section><h3>Vendor</h3><SignatureQR permitId={permit.id} reference={permit.number} role="Vendor" signature={permit.vendorSignature}/></section>
        <section><h3>Safety / Pre-Delivery Officer</h3><SignatureQR permitId={permit.id} reference={permit.number} role="Safety / Pre-Delivery Officer" signature={permit.safety?.signature}/></section>
      </div></section>
      <section className="panel" id="checklist-review">
        <div className="panel-header flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="section-title">{canReview ? 'Pemeriksaan Safety / Pre-Delivery' : 'Checklist vendor'}</h2><p className="muted">{summary.ok} OK · {summary.notOk} NOT OK · {summary.na} N/A · {summary.filled}/{summary.total} item vendor terisi</p></div>
          {canReview && <span className="font-semibold">{ROLE_LABELS.safety}</span>}
        </div>
        <div className="panel-body stack">
          {canReview && <div className="alert">Hasil vendor menjadi acuan awal, bukan persetujuan otomatis. Periksa silang semua item wajib dan bersyarat pada checklist ini. Item hijau harus OK. Pengecualian item kuning harus diterima secara eksplisit dengan alasan.</div>}
          <ChecklistEditor value={permit.checklist} readOnly={!canReview || saving} reviewItems={canReview ? review.items : undefined} onReviewChange={canReview ? (items) => setReview((current) => ({ ...current, items })) : undefined} />
        </div>
      </section>

      {canReview && <section className="panel">
        <div className="panel-header"><h2 className="section-title">Keputusan akhir dan penerbitan permit</h2></div>
        <div className="panel-body stack">
          <div className="grid-2">
            <SignatureInput role="Safety / Pre-Delivery Officer" name={review.name} nameLocked confirmed={signatureConfirmed} onConfirmChange={setSignatureConfirmed} disabled={saving}/>
            <div className="field"><label htmlFor="review-note">Catatan umum</label><textarea id="review-note" className="input min-h-28" disabled={saving} value={review.note} onChange={(event) => setReview((current) => ({ ...current, note: event.target.value }))} aria-describedby="review-note-help" /><p id="review-note-help" className="muted">Wajib untuk penolakan atau revisi. Jelaskan temuan dan perbaikan yang diperlukan.</p></div>
          </div>
          <p className="muted">Nama pemeriksa mengikuti akun aktif. Persetujuan menerbitkan permit langsung dengan dua tanda tangan: vendor dan petugas. Revisi atau penolakan memerlukan alasan, tanpa konfirmasi tanda tangan atau kode surat.</p>
          <div className="grid-2">
            <div className="field"><label htmlFor="permit-code">Kode surat untuk persetujuan <span aria-hidden="true">*</span></label><select id="permit-code" className="input" value={code} onChange={(event) => setCode(event.target.value)} disabled={saving}><option value="">Pilih kode yang dikonfigurasi</option>{config.codes.map((value) => <option value={value} key={value}>{value}</option>)}</select><p className="muted break-words">Pola aktif: {config.pattern}. Pola dan kode dikelola Admin.</p></div>
            <div><p className="font-semibold">Perkiraan nomor permit</p><p className="mt-2 break-words text-lg font-semibold">{candidate || 'Pilih kode surat terlebih dahulu'}</p><p className="muted">Nomor dan waktu terbit final ditetapkan oleh server saat persetujuan disimpan.</p></div>
          </div>
          {numberError && <div className="alert alert-error" role="alert">{numberError}</div>}
          {duplicate && <div className="alert alert-warning" role="status">Nomor ini sudah digunakan. Persetujuan dan penerbitan akan ditolak untuk mencegah duplikasi. Pilih kode lain atau minta Admin menambahkan [URUT] ke pola nomor.</div>}
          {!config.codes.length && <div className="alert alert-warning">Belum ada kode surat. Minta Admin menambahkan kode melalui Pengaturan. Revisi dan penolakan tetap tersedia.</div>}
          {approvalBlockers.length > 0 ? <div className="alert alert-warning" aria-live="polite"><strong>Persetujuan belum dapat disimpan</strong><ul className="list-disc pl-5">{approvalBlockers.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul><p className="mt-2">Anda tetap dapat meminta revisi atau menolak dengan identitas akun aktif dan catatan umum.</p></div> : <div className="alert alert-success" role="status">Checklist memenuhi persyaratan pemeriksaan. Lengkapi konfirmasi tanda tangan dan kode surat sebelum menyetujui dan menerbitkan.</div>}
          <div className="form-actions flex flex-wrap gap-3">
            <Button disabled={saving} variant="destructive" onClick={() => requestDecision('reject')}>Tolak pengajuan</Button>
            <Button disabled={saving} variant="outline" onClick={() => requestDecision('revision')}>Minta revisi</Button>
            <Button disabled={saving} onClick={() => requestDecision('approve')}>Setujui &amp; Terbitkan Permit</Button>
          </div>
          <p className="muted">Perubahan pemeriksaan baru tersimpan setelah keputusan dikonfirmasi. Data kerja yang belum dikonfirmasi akan hilang saat meninggalkan halaman atau mengganti akun.</p>
        </div>
      </section>}

      <ReviewResult review={permit.safety} vendorChecklist={permit.checklist} result={permit.status === 'issued' ? 'Permit terbit' : permit.status === 'rejected' ? 'Ditolak' : permit.status === 'revision' ? 'Perlu revisi' : 'Hasil tersimpan; menunggu keputusan akhir'} />

      <section className="panel">
        <div className="panel-header"><h2 className="section-title">Riwayat dan catatan pengajuan</h2></div>
        <div className="panel-body">
          {permit.history.length === 0 ? <p className="muted">Belum ada aktivitas yang tersimpan untuk pengajuan ini.</p> : <ol className="audit-list">{[...permit.history].reverse().map((entry) => <li className="audit-item" key={entry.id}>
            <div className="flex flex-wrap justify-between gap-2"><strong>{entry.action}</strong><time className="muted" dateTime={entry.date}>{formatDate(entry.date)}</time></div>
            <p className="muted">{entry.actor} · {(ROLE_LABELS as Partial<Record<string, string>>)[entry.role] ?? entry.role}</p>
            {entry.note && <p className="whitespace-pre-wrap break-words">{entry.note}</p>}
          </li>)}</ol>}
        </div>
      </section>


      <Dialog open={!!decision} onOpenChange={(open) => { if (!open && !saving) setDecision(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{decision ? DECISION_LABELS[decision] : 'Keputusan review'}?</DialogTitle><DialogDescription>Keputusan untuk {permit.number} akan disimpan di server lokal bersama identitas akun pemeriksa, hasil checklist, waktu, dan catatan.</DialogDescription></DialogHeader>
          <dl className="info-list"><div><dt>Pemeriksa</dt><dd>{review.name}</dd></div><div><dt>Catatan</dt><dd className="whitespace-pre-wrap break-words">{review.note || 'Tidak ada catatan umum.'}</dd></div></dl>
          {decision === 'approve' && <dl className="info-list"><div><dt>Kode surat</dt><dd>{code}</dd></div><div><dt>Nomor permit</dt><dd className="break-words">{candidate}</dd></div></dl>}
          <p className="alert">{decision === 'approve' ? 'Checklist disetujui dan permit izin masuk UT langsung terbit. Nomor final ditetapkan server; persetujuan vendor dan petugas akun aktif dicatat bersama. Ini bukan izin memuat / mengangkut unit. Setelah armada masuk UT dikonfirmasi, Safety / Pre-Delivery mengambil keputusan operasional terpisah: diizinkan memuat atau dikembalikan.' : decision === 'revision' ? 'Pengajuan kembali ke vendor. Pengiriman ulang akan memulai siklus review baru.' : 'Pengajuan menjadi ditolak dan tidak dapat diterbitkan.'}</p>
          <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setDecision(null)}>Batal</Button><Button variant={decision === 'reject' ? 'destructive' : 'default'} disabled={saving} onClick={confirmDecision}>{saving ? 'Menyimpan...' : decision === 'approve' ? 'Setujui & Terbitkan Permit' : 'Konfirmasi keputusan'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
