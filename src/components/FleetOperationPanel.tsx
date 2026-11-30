import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import type { Permit, Role, UTDecisionInput, UTDecisionStatus } from '../types';
import { UT_DECISION_LABELS } from '../lib/fleetOperation';
import { permitValidity } from '../lib/validity';
import { formatDate } from '../lib/workflow';
import { useNavigationGuard, useUnsavedChanges } from '../navigation';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

interface Props {
  permit: Permit;
  role: Role;
  onEnter: (note: string, expectedUpdatedAt: string) => void | Promise<void>;
  onDecide: (input: UTDecisionInput, expectedUpdatedAt: string) => void | Promise<void>;
}

export default function FleetOperationPanel({ permit, role, onEnter, onDecide }: Props) {
  const id = useId();
  const [editor, setEditor] = useState<'entry' | 'decision' | null>(null);
  const [status, setStatus] = useState<UTDecisionStatus | ''>('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const expectedVersion = useRef(permit.updatedAt);
  const initialStatus = useRef<UTDecisionStatus | ''>('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { requestLeave } = useNavigationGuard();
  useUnsavedChanges(editor !== null && (status !== initialStatus.current || Boolean(note) || confirmed));
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  const entry = permit.utEntry;
  const decision = permit.utDecision;
  const validity = permitValidity(permit);
  const valid = validity.state === 'active' || validity.state === 'expiring';
  const canEnter = role === 'safety' && !entry && valid;
  const canDecide = role === 'safety' && permit.status === 'issued' && Boolean(entry);
  const stale = editor !== null && expectedVersion.current !== permit.updatedAt;
  const reasonRequired = editor === 'decision' && (status === 'returned' || Boolean(decision));
  const actionLabel = entry ? decision ? 'Perbarui keputusan UT' : 'Catat keputusan UT' : 'Konfirmasi masuk UT';
  const dialogTitle = editor === 'entry' ? 'Konfirmasi masuk UT' : decision ? 'Perbarui keputusan UT' : 'Catat keputusan UT';

  function openEditor() {
    initialStatus.current = entry ? decision?.status ?? '' : '';
    expectedVersion.current = permit.updatedAt;
    setStatus(initialStatus.current);
    setNote('');
    setConfirmed(false);
    setError('');
    setEditor(entry ? 'decision' : 'entry');
  }
  function closeEditor() { if (!saving) requestLeave(() => setEditor(null)); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !confirmed || saving) return;
    if (stale) { setError('Data berubah sejak formulir dibuka. Salin catatan, lalu tutup dan buka kembali formulir untuk membaca data terbaru.'); return; }
    const currentValidity = permitValidity(permit).state;
    const currentlyValid = currentValidity === 'active' || currentValidity === 'expiring';
    if (editor === 'entry' && (!canEnter || !currentlyValid)) { setError('Masuk UT hanya dapat dikonfirmasi oleh Safety / Pre-Delivery dengan permit yang masih berlaku.'); return; }
    if (editor === 'decision' && (!canDecide || !status)) return;
    if (editor === 'decision' && status === 'allowed' && !currentlyValid) { setError('Permit tidak berlaku. Keputusan diizinkan memuat / mengangkut unit tidak dapat disimpan; pengembalian armada yang sudah masuk UT tetap dapat dicatat.'); return; }
    const trimmedNote = note.trim();
    if (trimmedNote.length > 1000 || (reasonRequired && trimmedNote.length < 10)) { setError(reasonRequired ? 'Alasan wajib diisi minimal 10 dan maksimal 1000 karakter setelah spasi tepi dihapus.' : 'Catatan maksimal 1000 karakter setelah spasi tepi dihapus.'); return; }
    if (editor === 'decision' && decision?.status === status && decision.note.trim() === trimmedNote) { setError('Keputusan dan catatan sama dengan yang tersimpan. Isi alasan baru untuk memperbarui keputusan.'); return; }
    setError('');
    setSaving(true);
    try {
      if (editor === 'entry') await onEnter(trimmedNote, expectedVersion.current);
      else await onDecide({ status: status as UTDecisionStatus, note: trimmedNote }, expectedVersion.current);
      setEditor(null);
      toast.success(editor === 'entry' ? 'Masuk UT tercatat. Keputusan memuat / mengangkut unit masih menunggu Safety / Pre-Delivery.' : 'Keputusan UT tercatat. Status penerbitan permit tidak diubah.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Pencatatan UT belum tersimpan. Periksa data dan coba lagi.');
    } finally { setSaving(false); }
  }

  if (permit.status !== 'issued' && !entry && !decision) return null;
  return <section id="operasional-ut" tabIndex={-1} className="panel ut-operation-panel" aria-labelledby={`${id}-title`}>
    <div className="panel-header">
      <div><h2 id={`${id}-title`}>Masuk UT dan keputusan operasional</h2><p className="muted text-sm">Permit terbit hanya mengizinkan masuk UT, bukan memuat / mengangkut unit.</p></div>
      {(canEnter || canDecide) && <Button ref={triggerRef} type="button" variant="outline" onClick={openEditor}>{actionLabel}</Button>}
    </div>
    <div className="panel-body stack">
      <div className="stack">
        <h3>Masuk UT</h3>
        {entry ? <dl className="info-list">
          <div><dt>Status masuk</dt><dd><strong>Armada sudah masuk UT</strong></dd></div>
          <div><dt>Petugas pencatat masuk</dt><dd>{entry.recordedBy}</dd></div>
          <div><dt>Waktu pencatatan masuk</dt><dd>{formatDate(entry.recordedAt)}</dd></div>
          <div><dt>Catatan masuk</dt><dd className="whitespace-pre-wrap">{entry.note || 'Tanpa catatan tambahan.'}</dd></div>
        </dl> : <div className="alert" role="status"><strong>{valid ? 'Menunggu kedatangan armada di lapangan.' : 'Belum ada konfirmasi armada masuk UT.'}</strong><p>Safety / Pre-Delivery perlu memastikan armada benar-benar sudah tiba dan masuk UT. Permit terbit dan notifikasi dibaca tidak membuktikan kedatangan.</p>{valid && role === 'safety' && <p>Tidak perlu diisi sekarang. Saat armada tiba, buka kembali tugas ini dari Notifikasi, lalu pilih Konfirmasi masuk UT. Tugas tetap menunggu sampai konfirmasi disimpan.</p>}</div>}
      </div>
      <div className="stack">
        <h3>Keputusan setelah masuk UT</h3>
        {decision ? <dl className="info-list">
          <div><dt>Keputusan terakhir</dt><dd><strong>{UT_DECISION_LABELS[decision.status]}</strong></dd></div>
          <div><dt>Petugas pembuat keputusan</dt><dd>{decision.recordedBy}</dd></div>
          <div><dt>Waktu pencatatan keputusan</dt><dd>{formatDate(decision.recordedAt)}</dd></div>
          <div><dt>Alasan / catatan keputusan</dt><dd className="whitespace-pre-wrap">{decision.note || 'Tanpa catatan tambahan.'}</dd></div>
        </dl> : <div className="alert" role="status"><strong>Belum diizinkan memuat / mengangkut unit.</strong><p>{entry ? 'Menunggu keputusan Safety / Pre-Delivery: diizinkan memuat / mengangkut unit atau armada dikembalikan beserta alasan.' : 'Keputusan Safety / Pre-Delivery baru dapat dicatat setelah konfirmasi masuk UT.'}</p></div>}
      </div>
      {!valid && <div className="alert alert-warning" role="status"><strong>Permit tidak dapat digunakan: {validity.label}.</strong><p>{decision?.status === 'allowed' ? 'Keputusan diizinkan memuat / mengangkut unit di atas hanya merupakan riwayat dan tidak dapat digunakan saat permit tidak berlaku. ' : ''}{entry ? 'Pengembalian armada yang sudah masuk UT tetap dapat dicatat. Opsi diizinkan memuat / mengangkut unit tidak tersedia.' : 'Konfirmasi masuk UT dan keputusan diizinkan memuat / mengangkut unit tidak tersedia.'}</p></div>}
      {role !== 'safety' && <p className="muted text-sm">Hanya Safety / Pre-Delivery yang dapat mengonfirmasi masuk UT dan mencatat keputusan. Vendor dan Administrator hanya dapat melihat catatan.</p>}
      <p className="muted text-sm">Pengembalian armada tidak otomatis mencabut permit. Jika ada kecelakaan atau masalah keselamatan yang membatalkan izin, gunakan <strong>Cabut permit</strong> pada bagian masa berlaku. Penerbitan dan seluruh catatan sebelumnya tetap menjadi riwayat.</p>
    </div>
    <Dialog open={editor !== null} onOpenChange={next => { if (!next) closeEditor(); }}>
      <DialogContent className="ut-operation-dialog" onCloseAutoFocus={event => { event.preventDefault(); triggerRef.current?.focus({ preventScroll: true }); }}>
        <form className="stack" onSubmit={save} aria-busy={saving}>
          <DialogHeader><DialogTitle>{dialogTitle}</DialogTitle><DialogDescription>{permit.number} · {permit.plate}. {editor === 'entry' ? 'Konfirmasikan kedatangan aktual, bukan rencana kedatangan. Masuk UT belum mengizinkan memuat / mengangkut unit.' : 'Tentukan apakah armada yang sudah masuk UT diizinkan memuat / mengangkut unit atau harus dikembalikan.'} Perubahan dicatat di server lokal bersama identitas petugas.</DialogDescription></DialogHeader>
          {editor === 'decision' && decision && <p className="alert">Keputusan tersimpan: <strong>{UT_DECISION_LABELS[decision.status]}</strong>. Pembaruan wajib disertai alasan baru; keputusan sebelumnya tetap tersedia di riwayat.</p>}
          {stale && <p className="alert alert-warning" role="alert">Data berubah sejak formulir dibuka. Salin catatan, lalu tutup dan buka kembali formulir sebelum menyimpan.</p>}
          {editor === 'decision' && <div className="field"><label htmlFor={`${id}-status`}>Keputusan UT</label><select id={`${id}-status`} required disabled={saving} value={status} onChange={event => setStatus(event.target.value as UTDecisionStatus | '')} aria-describedby={!valid ? `${id}-validity-help` : undefined}><option value="">Pilih keputusan</option>{Object.entries(UT_DECISION_LABELS).map(([value, label]) => <option key={value} value={value} disabled={value === 'allowed' && !valid}>{label}</option>)}</select></div>}
          {!valid && <p className="alert alert-warning" id={`${id}-validity-help`}>Permit tidak berlaku ({validity.label}). Tidak dapat mengizinkan masuk UT atau memuat / mengangkut unit. Pengembalian armada yang sudah masuk UT tetap dapat dicatat.</p>}
          <div className="field"><label htmlFor={`${id}-note`}>{reasonRequired ? 'Alasan pengembalian / pembaruan' : editor === 'entry' ? 'Catatan masuk UT (opsional)' : 'Catatan keputusan (opsional)'}</label><textarea id={`${id}-note`} rows={3} disabled={saving} required={reasonRequired} minLength={reasonRequired ? 10 : undefined} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} aria-describedby={`${id}-note-help`}/><p className="muted text-sm" id={`${id}-note-help`}>{reasonRequired ? 'Minimal 10, maksimal 1000 karakter setelah spasi tepi dihapus. Jelaskan alasan pengembalian atau perubahan keputusan.' : 'Maksimal 1000 karakter. Waktu yang disimpan adalah waktu pencatatan, bukan waktu kejadian yang diasumsikan.'}</p></div>
          <label className="checkbox-label"><input type="checkbox" required disabled={saving} checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/><span>{editor === 'entry' ? 'Saya sudah memastikan armada benar-benar tiba dan masuk UT.' : 'Saya sudah memastikan keputusan operasional untuk armada yang sudah masuk UT.'}</span></label>
          <p className="muted text-sm">Pencatatan ini tidak menerbitkan, memperpanjang, atau mencabut permit. Tindakan pencabutan tetap memerlukan konfirmasi terpisah.</p>
          {error && <p ref={errorRef} tabIndex={-1} className="alert alert-error" role="alert">{error}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={closeEditor}>Batal</Button><Button type="submit" disabled={saving || stale || !confirmed || (editor === 'entry' ? !canEnter : !canDecide || !status || (status === 'allowed' && !valid))}>{saving ? 'Menyimpan...' : editor === 'entry' ? 'Simpan konfirmasi masuk UT' : 'Simpan keputusan UT'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
