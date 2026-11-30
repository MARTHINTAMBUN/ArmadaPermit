import { useId, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { Signature } from '../types';
import { formatDate } from '../lib/workflow';

export function SignatureInput({ role, name, onNameChange, confirmed, onConfirmChange, disabled = false, nameLocked = false }: { role: string; name: string; onNameChange?: (name: string) => void; confirmed: boolean; onConfirmChange: (confirmed: boolean) => void; disabled?: boolean; nameLocked?: boolean }) {
  const id = useId();
  const validName = Boolean(name.trim()) && name.trim().length <= 100;
  const [generatedName, setGeneratedName] = useState('');
  const requiresEnter = role === 'Vendor';
  const qrReady = validName && (!requiresEnter || generatedName === name.trim());
  return <section className="signature-input stack" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Tanda tangan QR {role}</h3>
    <label className="field" htmlFor={`${id}-name`}><span>Nama penanda tangan {role}</span><input id={`${id}-name`} autoComplete="name" maxLength={100} value={name} readOnly={nameLocked} disabled={disabled} aria-describedby={nameLocked ? `${id}-identity-help` : requiresEnter ? `${id}-generate-help` : undefined} onKeyDown={event => {
      if (!requiresEnter || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (validName && !disabled) setGeneratedName(name.trim());
    }} onChange={event => { if (nameLocked) return; setGeneratedName(''); onNameChange?.(event.target.value); onConfirmChange(false); }}/></label>
    {nameLocked && <p id={`${id}-identity-help`} className="muted text-sm">Nama mengikuti akun yang sedang masuk dan tidak dapat diubah pada formulir.</p>}
    {requiresEnter && <p id={`${id}-generate-help`} className="muted text-sm">Isi nama, lalu tekan Enter untuk membuat QR. Enter tidak mengirim pengajuan.</p>}
    {qrReady ? <figure className="approval-qr">
      <QRCodeSVG value={JSON.stringify({ jenis: 'PRATINJAU PERSETUJUAN', peran: role, nama: name.trim() })} size={224} level="M" marginSize={4} title={`Pratinjau tanda tangan QR ${role}: ${name.trim()}`}/>
      <figcaption><strong>{name.trim()}</strong><br/>QR berbasis nama. Pratinjau, belum disimpan.</figcaption>
    </figure> : <p className="muted text-sm">{requiresEnter ? 'QR belum dibuat. Tekan Enter setelah mengisi nama.' : 'Isi nama untuk menampilkan QR secara otomatis.'}</p>}
    <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={disabled || !qrReady} onChange={event => onConfirmChange(event.target.checked)}/><span>Saya menyetujui pencatatan nama ini sebagai persetujuan pengajuan.</span></label>
    <p className="muted text-sm">{nameLocked ? 'Tanda tangan menggunakan identitas akun aktif.' : requiresEnter ? 'Mengubah nama menghapus pratinjau QR dan membatalkan persetujuan. Tekan Enter untuk membuat QR kembali.' : 'Mengubah nama memperbarui QR dan membatalkan persetujuan.'} QR final dicatat bersama referensi pengajuan dan waktu setelah tindakan berhasil. Bukan tanda tangan elektronik tersertifikasi.</p>
  </section>;
}

export function SignatureQR({ permitId, reference, role, signature }: { permitId: string; reference: string; role: string; signature?: Signature }) {
  if (!signature?.name.trim()) return <p className="muted text-sm">Tanda tangan QR {role} belum tercatat.</p>;
  const value = `${window.location.origin}/api/verify/${encodeURIComponent(permitId)}`;
  return <div className="signature-result">
    <figure className="approval-qr"><QRCodeSVG value={value} size={224} level="M" marginSize={4} title={`Verifikasi ${reference}, persetujuan ${role}: ${signature.name}`}/><figcaption><strong>{signature.name}</strong><br/>{formatDate(signature.date)}<br/>QR status permit di server lokal. Bukan tanda tangan tersertifikasi.</figcaption></figure>
  </div>;
}
