import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Permit, Role } from '../types';
import { permitValidity } from '../lib/validity';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

export interface PermitValidityProps {
  permit: Permit;
  now?: Date;
  compact?: boolean;
}

export function PermitValidity({ permit, now, compact = false }: PermitValidityProps) {
  const validity = permitValidity(permit, now);
  const deadline = validity.validUntil ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(validity.validUntil)) : null;
  const description = validity.state === 'not-issued'
    ? 'Perhitungan dimulai setelah permit diterbitkan.'
    : validity.state === 'unknown'
      ? 'Tanggal terbit atau waktu acuan tidak tersedia atau tidak valid. Masa berlaku tidak dapat dihitung.'
      : validity.state === 'revoked'
        ? 'Pencabutan tercatat di server lokal.'
        : validity.daysRemaining === 0
          ? 'Masa berlaku berakhir hari ini, pada akhir hari kalender lokal.'
          : validity.state === 'expired'
            ? `Masa berlaku telah lewat ${Math.abs(validity.daysRemaining!)} hari kalender.`
            : `${validity.daysRemaining} hari kalender tersisa.`;

  if (compact) return <span className="inline-flex min-w-0 flex-col gap-1 break-words" title={`${description} Status sistem tidak menggantikan verifikasi resmi perusahaan.`}>
    <span>{validity.label}</span>
    {deadline && <small className="muted">{validity.state === 'revoked' ? 'Batas awal' : 'Batas'}: <time dateTime={validity.validUntil!}>{deadline}</time></small>}
  </span>;

  const alertClass = validity.state === 'revoked' || validity.state === 'expired'
    ? 'alert alert-error'
    : validity.state === 'expiring' || validity.state === 'unknown'
      ? 'alert alert-warning'
      : 'alert';

  return <section className={`${alertClass} min-w-0 break-words`} aria-label="Masa berlaku permit">
    <p><strong>Masa berlaku: {validity.label}</strong></p>
    <p>{description}</p>
    {deadline && <p>{validity.state === 'revoked' ? 'Batas awal' : 'Berlaku sampai'}: <time dateTime={validity.validUntil!}>{deadline}</time> (termasuk seluruh hari tersebut).</p>}
    {validity.state === 'revoked' && <p className="whitespace-pre-wrap">Alasan pencabutan: {permit.revocationReason?.trim() || 'Tidak tercatat.'}</p>}
    <p className="mt-2">Perhitungan sistem: satu bulan kalender dari tanggal terbit, mengikuti akhir bulan bila tanggal yang sama tidak tersedia. Keabsahan operasional mengikuti prosedur perusahaan.</p>
  </section>;
}

export interface PermitLifecycleActionsProps {
  permit: Permit;
  role: Role;
  onRenew?: (permitId: string, expectedUpdatedAt: string) => Permit | void | Promise<Permit | void>;
  onRevoke?: (permitId: string, reason: string, expectedUpdatedAt: string) => void | Promise<void>;
  /** Parent supplies this when an unfinished renewal already exists. */
  renewalDisabledReason?: string;
}

type LifecycleAction = 'renew' | 'revoke';

export function PermitLifecycleActions({ permit, role, onRenew, onRevoke, renewalDisabledReason }: PermitLifecycleActionsProps) {
  const id = useId();
  const [action, setAction] = useState<LifecycleAction | null>(null);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pendingRef = useRef(false);
  const expectedVersion = useRef(permit.updatedAt);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  const canRenew = role === 'vendor' && permit.status === 'issued' && Boolean(onRenew);
  const canRevoke = role === 'safety' && permit.status === 'issued' && !permit.revokedAt && Boolean(onRevoke);

  function openDialog(nextAction: LifecycleAction, trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    expectedVersion.current = permit.updatedAt;
    setReason('');
    setConfirmed(false);
    setError('');
    setNotice('');
    setAction(nextAction);
  }

  async function confirmAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current || !action) return;
    if (expectedVersion.current !== permit.updatedAt) {
      setError('Data berubah sejak dialog dibuka. Tutup dan buka kembali tindakan untuk memakai data terbaru.');
      return;
    }
    if (!confirmed) {
      setError('Centang konfirmasi sebelum melanjutkan.');
      return;
    }
    const trimmedReason = reason.trim();
    if (action === 'revoke' && !trimmedReason) {
      setError('Alasan pencabutan wajib diisi.');
      return;
    }

    pendingRef.current = true;
    setPending(true);
    setError('');
    try {
      if (action === 'renew') {
        if (!canRenew || !onRenew) throw new Error('Perpanjangan hanya tersedia bagi vendor untuk permit yang sudah terbit.');
        if (renewalDisabledReason) throw new Error(renewalDisabledReason);
        await onRenew(permit.id, expectedVersion.current);
        setNotice('Draft perpanjangan tersimpan. Lengkapi dan ajukan draft untuk pemeriksaan baru.');
      } else {
        if (!canRevoke || !onRevoke) throw new Error('Pencabutan hanya tersedia bagi petugas Safety untuk permit terbit yang belum dicabut.');
        await onRevoke(permit.id, trimmedReason, expectedVersion.current);
        setNotice('Pencabutan permit tersimpan di server lokal.');
      }
      setAction(null);
      setReason('');
      setConfirmed(false);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'Perubahan tidak dapat disimpan. Periksa data dan coba lagi.');
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  if (!canRenew && !canRevoke && !notice && !action) return null;

  return <div className="no-print flex min-w-0 flex-col gap-3">
    <div className="form-actions">
      {canRenew && <Button type="button" variant="outline" disabled={pending || Boolean(renewalDisabledReason)} aria-describedby={renewalDisabledReason ? `${id}-renewal-help` : undefined} onClick={(event) => openDialog('renew', event.currentTarget)}>Buat draft perpanjangan</Button>}
      {renewalDisabledReason && <p id={`${id}-renewal-help`} className="muted text-sm">{renewalDisabledReason}</p>}
      {canRevoke && <Button type="button" variant="destructive" disabled={pending} onClick={(event) => openDialog('revoke', event.currentTarget)}>Cabut permit</Button>}
    </div>
    {notice && <p ref={noticeRef} tabIndex={-1} className="alert alert-success break-words" role="status">{notice}</p>}
    <Dialog open={action !== null} onOpenChange={(open) => { if (!open && !pendingRef.current) setAction(null); }}>
      <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); if (triggerRef.current?.isConnected) triggerRef.current.focus(); else noticeRef.current?.focus(); }}>
        <form className="stack" onSubmit={confirmAction} aria-busy={pending}>
          <DialogHeader>
            <DialogTitle>{action === 'revoke' ? 'Cabut permit?' : 'Buat draft perpanjangan?'}</DialogTitle>
            <DialogDescription className="break-words">{permit.permitNumber || permit.number} · {permit.plate}. Perubahan dicatat di database lokal. Keabsahan operasional tetap mengikuti prosedur perusahaan.</DialogDescription>
          </DialogHeader>
          {action === 'revoke' ? <>
            <p className="alert alert-warning">Pencabutan dicatat bersama alasan dan identitas petugas. Catatan permit lama tetap tersimpan dan tidak dapat diaktifkan kembali.</p>
            <div className="field">
              <label htmlFor={`${id}-reason`}>Alasan pencabutan</label>
              <textarea id={`${id}-reason`} className="input min-h-28" value={reason} required minLength={10} maxLength={1000} disabled={pending} onChange={(event) => setReason(event.target.value)} aria-describedby={`${id}-reason-help${error ? ` ${id}-error` : ''}`} aria-invalid={error && reason.trim().length < 10 ? true : undefined} />
              <p className="muted" id={`${id}-reason-help`}>Tuliskan alasan pencabutan 10–1000 karakter. Alasan disimpan bersama identitas petugas.</p>
            </div>
          </> : <p className="alert">Perpanjangan membuat draft baru yang terhubung ke permit ini. Permit lama tidak berubah. Draft harus dilengkapi dan diajukan kembali; persetujuan, tanda tangan, dan bukti dokumen lama tidak menjadi persetujuan baru.</p>}
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={confirmed} required disabled={pending} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>{action === 'revoke' ? 'Saya mengonfirmasi pencabutan permit ini dan alasan yang saya isi.' : 'Saya memahami draft perpanjangan memerlukan pengajuan dan pemeriksaan baru.'}</span>
          </label>
          {error && <p className="alert alert-error break-words" role="alert" id={`${id}-error`}>{error}</p>}
          {pending && <p className="muted text-sm" role="status">{action === 'revoke' ? 'Menyimpan pencabutan...' : 'Membuat draft perpanjangan...'}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setAction(null)}>Batal</Button>
            <Button type="submit" variant={action === 'revoke' ? 'destructive' : 'default'} disabled={pending || !confirmed || (action === 'revoke' && !reason.trim()) || (action === 'renew' && Boolean(renewalDisabledReason))}>{pending ? 'Memproses...' : action === 'revoke' ? 'Konfirmasi pencabutan' : 'Buat draft perpanjangan'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

export default PermitValidity;
