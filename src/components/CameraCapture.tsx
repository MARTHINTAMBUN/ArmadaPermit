import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import './camera-capture.css';

type Phase = 'starting' | 'live' | 'review' | 'error';
type Facing = 'environment' | 'user';

const MESSAGES = {
  insecure: 'Kamera tidak tersedia pada koneksi ini. Buka aplikasi lewat HTTPS atau localhost, lalu coba lagi.',
  denied: 'Akses kamera ditolak. Izinkan kamera pada ikon kunci di address bar, lalu tekan Coba lagi.',
  missing: 'Kamera tidak ditemukan. Pastikan perangkat memiliki kamera dan tidak sedang dipakai aplikasi lain.',
  ended: 'Sambungan kamera terputus. Periksa kamera, lalu tekan Coba lagi.',
  paused: 'Kamera dihentikan karena halaman tidak aktif. Tekan Coba lagi untuk melanjutkan.',
  generic: 'Kamera gagal dibuka. Tekan Coba lagi atau gunakan perangkat dengan kamera.',
};

function cameraMessage(caught: unknown): string {
  if (caught instanceof DOMException) {
    if (caught.name === 'NotAllowedError' || caught.name === 'SecurityError') return MESSAGES.denied;
    if (caught.name === 'NotFoundError' || caught.name === 'OverconstrainedError' || caught.name === 'DevicesNotFoundError') return MESSAGES.missing;
    if (caught.name === 'NotReadableError' || caught.name === 'TrackStartError' || caught.name === 'AbortError') return MESSAGES.missing;
  }
  return MESSAGES.generic;
}

interface CameraCaptureProps {
  open: boolean;
  label: string;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (file: File) => void;
  returnFocusRef?: RefObject<HTMLButtonElement>;
}

export default function CameraCapture({ open, label, busy, onOpenChange, onCapture, returnFocusRef }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef(0);
  const fileSeqRef = useRef(0);
  const [phase, setPhase] = useState<Phase>('starting');
  const [message, setMessage] = useState('');
  const [facing, setFacing] = useState<Facing>('environment');
  const [canFlip, setCanFlip] = useState(false);
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<{ url: string; blob: Blob } | null>(null);
  const [capturing, setCapturing] = useState(false);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    const video = videoRef.current;
    if (video) video.srcObject = null;
    setReady(false);
  }, []);

  const start = useCallback(async (requested?: Facing) => {
    const target: Facing = requested ?? (facing === 'environment' ? 'environment' : 'user');
    const token = sessionRef.current + 1;
    sessionRef.current = token;
    stopStream();
    setShot((previous) => { if (previous) URL.revokeObjectURL(previous.url); return null; });
    setMessage('');
    setFacing(target);
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.getUserMedia) {
      setPhase('error');
      setMessage(MESSAGES.insecure);
      return;
    }
    setPhase('starting');
    try {
      const stream = await media.getUserMedia({ audio: false, video: { facingMode: { ideal: target }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (token !== sessionRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      streamRef.current = stream;
      for (const track of stream.getVideoTracks()) {
        track.onended = () => {
          if (token !== sessionRef.current) return;
          stopStream();
          setPhase('error');
          setMessage(MESSAGES.ended);
        };
      }
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        void video.play().catch(() => { if (token === sessionRef.current) { setPhase('error'); setMessage(MESSAGES.generic); } });
      }
      setPhase('live');
      const devices = await media.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
      if (token === sessionRef.current) setCanFlip(devices.filter((device) => device.kind === 'videoinput').length > 1);
    } catch (caught) {
      if (token !== sessionRef.current) return;
      stopStream();
      setPhase('error');
      setMessage(cameraMessage(caught));
    }
  }, [facing, stopStream]);

  useEffect(() => {
    if (!open) {
      sessionRef.current += 1;
      stopStream();
      setShot((previous) => { if (previous) URL.revokeObjectURL(previous.url); return null; });
      setPhase('starting');
      setMessage('');
      setCapturing(false);
      return;
    }
    void start();
    // The camera must start only for a fresh dialog open, not on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => { sessionRef.current += 1; stopStream(); }, [stopStream]);

  useEffect(() => {
    if (!open) return;
    const suspend = () => {
      if (document.visibilityState !== 'visible') {
        sessionRef.current += 1;
        stopStream();
        setShot((previous) => { if (previous) URL.revokeObjectURL(previous.url); return null; });
        setPhase('error');
        setMessage(MESSAGES.paused);
      }
    };
    document.addEventListener('visibilitychange', suspend);
    return () => document.removeEventListener('visibilitychange', suspend);
  }, [open, stopStream]);

  function capture() {
    const video = videoRef.current;
    if (!video || phase !== 'live' || capturing) return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!ready || !width || !height) {
      setMessage('Kamera belum menampilkan gambar. Tunggu sebentar, lalu jepret kembali.');
      return;
    }
    const token = sessionRef.current;
    setCapturing(true);
    setMessage('');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      setCapturing(false);
      setMessage('Browser tidak mendukung pengambilan foto dari kamera.');
      return;
    }
    context.drawImage(video, 0, 0, width, height);
    canvas.toBlob((blob) => {
      if (token !== sessionRef.current) return;
      setCapturing(false);
      if (!blob) {
        setMessage('Foto gagal diambil. Ulangi penjepretan.');
        return;
      }
      const url = URL.createObjectURL(blob);
      setShot((previous) => { if (previous) URL.revokeObjectURL(previous.url); return { url, blob }; });
      setPhase('review');
    }, 'image/jpeg', 0.92);
  }

  function useShot() {
    if (!shot || busy) return;
    fileSeqRef.current += 1;
    const stamp = new Date();
    const two = (value: number) => value.toString().padStart(2, '0');
    const name = `kamera-${stamp.getFullYear()}${two(stamp.getMonth() + 1)}${two(stamp.getDate())}-${two(stamp.getHours())}${two(stamp.getMinutes())}${two(stamp.getSeconds())}-${fileSeqRef.current}.jpg`;
    onCapture(new File([shot.blob], name, { type: 'image/jpeg' }));
  }

  function retake() {
    setShot((previous) => { if (previous) URL.revokeObjectURL(previous.url); return null; });
    setMessage('');
    if (streamRef.current) setPhase('live');
    else void start();
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!next) { sessionRef.current += 1; stopStream(); } onOpenChange(next); }}>
    <DialogContent className="camera-dialog" onCloseAutoFocus={(event) => {
      event.preventDefault();
      returnFocusRef?.current?.focus();
    }}>
      <DialogHeader>
        <DialogTitle>Ambil foto {label}</DialogTitle>
        <DialogDescription id="camera-hint">
          {phase === 'review'
            ? 'Periksa hasil foto. Ketuk Ulangi untuk memotret kembali, atau Gunakan foto untuk memakainya sebagai lampiran.'
            : 'Arahkan kamera ke objek atau dokumen. Foto hanya diambil setelah Anda menekan Jepret.'}
        </DialogDescription>
      </DialogHeader>
      <div className="camera-stage">
        <video className="camera-view" ref={videoRef} hidden={phase === 'review'} muted playsInline autoPlay aria-describedby="camera-hint" aria-label={`Pratinjau kamera untuk ${label}`} onLoadedMetadata={() => setReady(true)} onPlaying={() => setReady(true)} />
        {phase === 'review' && shot && <img className="camera-view" src={shot.url} alt={`Hasil foto ${label}`} width={960} height={720} />}
        {phase === 'starting' && <p className="camera-overlay" role="status">Menyalakan kamera...</p>}
      </div>
      {message && <p className={phase === 'error' ? 'field-error' : 'camera-note'} role={phase === 'error' ? 'alert' : 'status'}>{message}</p>}
      <div className="camera-actions">
        {phase === 'error' && <Button type="button" onClick={() => void start()}>Coba lagi</Button>}
        {phase === 'live' && <Button type="button" onClick={capture} disabled={!ready || capturing || busy} aria-busy={capturing}>{capturing ? 'Menjepret...' : ready ? 'Jepret' : 'Menyiapkan kamera...'}</Button>}
        {phase === 'review' && <>
          <Button type="button" variant="outline" onClick={retake} disabled={busy}>Ulangi</Button>
          <Button type="button" onClick={useShot} disabled={busy} aria-busy={busy}>{busy ? 'Menyimpan...' : 'Gunakan foto'}</Button>
        </>}
        {canFlip && (phase === 'live' || phase === 'starting') && <Button type="button" variant="ghost" onClick={() => void start(facing === 'environment' ? 'user' : 'environment')} disabled={busy}>{facing === 'environment' ? 'Ganti ke kamera depan' : 'Ganti ke kamera belakang'}</Button>}
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Batal</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
