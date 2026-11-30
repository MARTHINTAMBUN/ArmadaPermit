import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { useApp } from '../store';
import { Button } from './ui/button';
import { useUnsavedChanges } from '../navigation';

export default function NumberSettings() {
  const { role, config, setConfig } = useApp();
  const [pattern, setPattern] = useState(config.pattern);
  const [codesText, setCodesText] = useState(config.codes.join('\n'));
  const [saving, setSaving] = useState(false);
  const isAdmin = role === 'admin';
  const [savedInput, setSavedInput] = useState({ pattern: config.pattern, codes: config.codes.join('\n') });
  useUnsavedChanges(isAdmin && (pattern !== savedInput.pattern || codesText !== savedInput.codes));

  async function saveNumberConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!isAdmin) {
      toast.error('Hanya Admin yang dapat mengubah konfigurasi nomor.');
      return;
    }
    const codes = codesText.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean);
    const nextPattern = pattern.trim();
    if (!nextPattern.includes('[KODE]') || !nextPattern.includes('[TAHUN]')) {
      toast.error('Pola nomor wajib memuat [KODE] dan [TAHUN].');
      return;
    }
    if (!codes.length || codes.some((value) => !/^[A-Z0-9-]{2,12}$/.test(value)) || new Set(codes).size !== codes.length) {
      toast.error('Isi kode unik 2 sampai 12 karakter, hanya huruf kapital, angka, atau tanda hubung.');
      return;
    }
    setSaving(true);
    try {
      await setConfig({ pattern: nextPattern, codes });
      setSavedInput({ pattern, codes: codesText });
      toast.success('Konfigurasi nomor permit disimpan di server lokal. Nomor permit yang sudah terbit tidak berubah.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Konfigurasi tidak dapat disimpan.');
    } finally { setSaving(false); }
  }

  return <section className="panel">
    <div className="panel-header"><h2 className="section-title">Konfigurasi penomoran surat</h2></div>
    <div className="panel-body stack">
      <p className="muted">Admin mengelola pola dan daftar kode untuk penerbitan berikutnya. Safety / Pre-Delivery Officer memilih kode surat secara eksplisit saat menyetujui sekaligus menerbitkan permit, bukan berdasarkan jenis armada. Nomor permit yang sudah terbit tidak berubah.</p>
      {!isAdmin && <div className="alert" role="status">Pengaturan ini hanya dapat diubah oleh Admin melalui Portal Admin. Konfigurasi tersimpan ditampilkan dalam mode baca saja.</div>}
      {isAdmin && <form className="stack" onSubmit={saveNumberConfig} aria-busy={saving}>
        <fieldset disabled={saving} className="stack">
        <div className="grid-2">
          <div className="field"><label htmlFor="number-pattern">Pola nomor surat</label><input id="number-pattern" className="input" value={pattern} required onChange={(event) => setPattern(event.target.value)} placeholder="PERMIT ARM/0.1/[KODE]/[TAHUN]" aria-describedby="pattern-help" /><p className="muted" id="pattern-help">Wajib memuat [KODE] dan [TAHUN]. Tambahkan [URUT] untuk nomor urut otomatis per kode dan tahun, misalnya PERMIT ARM/0.1/[KODE]/[TAHUN]/[URUT].</p></div>
          <div className="field"><label htmlFor="number-codes">Daftar kode surat</label><textarea id="number-codes" className="input min-h-28" value={codesText} required onChange={(event) => setCodesText(event.target.value)} aria-describedby="codes-help" /><p className="muted" id="codes-help">Satu kode per baris atau pisahkan dengan koma. Kode unik terdiri dari 2 sampai 12 karakter: huruf kapital, angka, dan tanda hubung.</p></div>
        </div>
        <div className="form-actions flex flex-wrap gap-3"><Button type="button" variant="outline" onClick={() => setPattern('PERMIT ARM/0.1/[KODE]/[TAHUN]/[URUT]')}>Gunakan pola dengan nomor urut</Button><Button type="submit">Simpan konfigurasi nomor</Button></div>
        </fieldset>
      </form>}
      <div className="stack" aria-live="polite">
        <p className="break-words"><strong>Pola aktif tersimpan:</strong> {config.pattern}</p>
        <p className="break-words"><strong>Kode tersedia:</strong> {config.codes.join(', ') || 'Belum dikonfigurasi'}</p>
      </div>
      <div className="alert alert-warning">Penerbitan menolak nomor yang sudah digunakan. Gunakan [URUT] untuk membedakan penerbitan berulang dengan kode dan tahun yang sama, atau sediakan kode surat lain. Keunikan nomor diperiksa saat officer menyetujui sekaligus menerbitkan permit.</div>
    </div>
  </section>;
}
