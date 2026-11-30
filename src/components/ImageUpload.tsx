import { useId, useRef, useState } from 'react';
import type { UploadedDocument } from '../types';
import CameraCapture from './CameraCapture';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { api } from '../lib/api';

const MAX_INPUT = 2 * 1024 * 1024;
const MAX_CAPTURE_INPUT = 12 * 1024 * 1024;

async function prepareImage(file: File, maxOutput: number, maxInput: number): Promise<UploadedDocument> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Gunakan gambar JPEG, PNG, atau WEBP.');
  if (file.size > maxInput) throw new Error(maxInput > 2 * 1024 * 1024 ? 'Foto kamera terlalu besar. Ambil ulang foto.' : 'Ukuran berkas maksimal 2 MB.');
  if (file.size === 0) throw new Error('Berkas kosong. Pilih gambar yang dapat dibuka.');
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => signature[index] === byte);
  const webp = signature[0] === 82 && signature[1] === 73 && signature[2] === 70 && signature[3] === 70 && signature[8] === 87 && signature[9] === 69 && signature[10] === 66 && signature[11] === 80;
  if (!(file.type === 'image/jpeg' && jpeg || file.type === 'image/png' && png || file.type === 'image/webp' && webp)) throw new Error('Isi berkas tidak sesuai format gambar. Pilih JPEG, PNG, atau WEBP yang asli.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('Gambar rusak atau tidak dapat dibuka. Pilih gambar lain.'); }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Gambar tidak memiliki ukuran yang valid.');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    let scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
    let quality = 0.85;
    let dataUrl = '';
    let size = 0;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
      size = encoded.length * 3 / 4 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
      if (size <= maxOutput) break;
      if (quality > 0.5) quality -= 0.12;
      else scale *= 0.78;
    }
    if (!dataUrl.startsWith('data:image/jpeg;base64,') || size > maxOutput) throw new Error('Gambar belum dapat diperkecil. Ambil atau pilih gambar dengan resolusi lebih rendah.');
    const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const body = new FormData();
    body.append('file', new Blob([bytes], { type: 'image/jpeg' }), file.name);
    return await api<UploadedDocument>('/photos', { method: 'POST', body });
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface ImageUploadProps {
  label: string;
  required?: boolean;
  value?: UploadedDocument;
  onChange?: (value: UploadedDocument | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  readOnly?: boolean;
  maxStoredKB?: number;
  sourceMode?: 'camera' | 'file';
}

export default function ImageUpload({ label, required = false, value, onChange, onBusyChange, disabled = false, readOnly = false, maxStoredKB = 100, sourceMode = 'camera' }: ImageUploadProps) {
  const id = useId();
  const processing = useRef(false);
  const requestRef = useRef(0);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function processFile(file: File, maxInput = MAX_INPUT) {
    if (readOnly || disabled || processing.current) return false;
    processing.current = true;
    const request = requestRef.current + 1;
    requestRef.current = request;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    try {
      const image = await prepareImage(file, maxStoredKB * 1024, maxInput);
      if (request !== requestRef.current) return false;
      onChange?.(image);
      return true;
    } catch (caught) {
      if (request === requestRef.current) setError(caught instanceof Error ? caught.message : 'Gambar gagal diproses. Ambil atau pilih ulang gambar.');
      return false;
    } finally {
      if (request === requestRef.current) {
        processing.current = false;
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }

  async function selectFile(files: FileList | null) {
    if (readOnly || disabled || processing.current || !files?.length) return;
    if (files.length !== 1) { setError('Pilih satu gambar untuk setiap lampiran.'); return; }
    await processFile(files[0]);
  }

  async function capturePhoto(file: File) {
    const saved = await processFile(file, MAX_CAPTURE_INPUT);
    if (saved) setCameraOpen(false);
  }

  const camera = sourceMode === 'camera';
  const hint = camera
    ? `Foto diambil langsung dari kamera perangkat. Disimpan hingga ${maxStoredKB} KB.`
    : `Pilih atau tarik JPEG, PNG, WEBP, maks. 2 MB. Disimpan hingga ${maxStoredKB} KB.`;
  const describedBy = `${id}-hint${error ? ` ${id}-error` : ''}`;

  return <section className="checklist-image" aria-labelledby={`${id}-title`} aria-busy={busy}>
    <h5 id={`${id}-title`} className={readOnly ? 'image-upload-title' : 'sr-only'}>{label} <span className="muted">({required ? 'wajib' : 'opsional'})</span></h5>
    <div className="image-upload-body">
      {!readOnly && (camera
        ? <div className="image-upload-picker image-upload-camera">
          <p id={`${id}-hint`} className="text-sm">{value ? `Ganti foto ${label}` : `Ambil foto ${label}`} <span className="muted">({required ? 'wajib' : 'opsional'})</span></p>
          <Button type="button" variant="outline" ref={cameraButtonRef} disabled={disabled || busy} aria-describedby={describedBy} aria-haspopup="dialog" onClick={() => { setError(''); setCameraOpen(true); }}>{value ? `Ganti foto ${label}` : `Buka kamera untuk ${label}`}</Button>
          <p className="muted text-sm">{hint}</p>
        </div>
        : <div
          className={`image-upload-picker${dragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => { event.preventDefault(); if (!disabled && !busy) setDragging(true); }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(event) => { event.preventDefault(); setDragging(false); void selectFile(event.dataTransfer.files); }}
        >
          <div className="field">
            <label htmlFor={`${id}-file`}>{value ? `Ganti gambar ${label}` : `Pilih gambar ${label}`} <span className="muted">({required ? 'wajib' : 'opsional'})</span></label>
            <input id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled || busy} aria-required={required} aria-describedby={describedBy} aria-invalid={Boolean(error)} onChange={(event) => { void selectFile(event.currentTarget.files); event.currentTarget.value = ''; }} />
            <p id={`${id}-hint`} className="muted text-sm">{hint}</p>
          </div>
        </div>)}
      {busy && <p role="status" className="muted text-sm">Memproses dan mengunggah gambar {label} ke server lokal...</p>}
      {error && <p id={`${id}-error`} role="alert" className="field-error">{error}</p>}
      {value ? <>
        <div className="image-upload-attachment">
          {value.dataUrl && <img src={value.dataUrl} alt={`Gambar ${label}: ${value.name}`} width={96} height={72} loading="lazy" />}
          <div className="image-upload-details">
            <p className="text-sm"><strong>{value.name}</strong><br /><span className="muted">{`Tersimpan di server: ${Math.max(1, Math.round(value.size / 1024))} KB`}</span></p>
            <div className="image-upload-actions">
              <Button type="button" size="sm" variant="outline" onClick={() => setPreview(true)} disabled={busy} aria-label={`Lihat ${label}`}>Lihat</Button>
              {!readOnly && <Button type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => { onChange?.(undefined); setError(''); }} aria-label={`Hapus ${label}`}>Hapus</Button>}
            </div>
          </div>
        </div>
      </> : <p className={required ? 'field-error' : 'muted text-sm'}>{required ? `${label} wajib dilampirkan; belum ada ${camera ? 'foto' : 'gambar'}.` : 'Belum ada foto.'}</p>}
      {camera && <CameraCapture
        open={cameraOpen && !readOnly}
        label={label}
        busy={busy}
        returnFocusRef={cameraButtonRef}
        onOpenChange={setCameraOpen}
        onCapture={(file) => { void capturePhoto(file); }}
      />}
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>Pratinjau {label}</DialogTitle><DialogDescription>{readOnly ? 'Gambar yang dilampirkan vendor pada pengajuan ini.' : 'Periksa keterbacaan gambar sebelum mengajukan.'}</DialogDescription></DialogHeader>
          {value && (value.dataUrl ? <img src={value.dataUrl} alt={`Gambar ${label}: ${value.name}`} width={1000} height={700} className="max-h-[65dvh] w-full object-contain" /> : <p className="alert">Gambar tidak dapat dimuat dari server lokal. Muat ulang halaman; jika tetap gagal, unggah ulang foto ini.</p>)}
        </DialogContent>
      </Dialog>
    </div>
  </section>;
}
