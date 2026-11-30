import { useEffect, useMemo, useRef, useState } from 'react';
import type { Permit, Role } from '../types';
import { deriveNotifications, type PermitNotification } from '../lib/notifications';
import { PortalLink } from './PortalLink';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { api } from '../lib/api';

export interface NotificationsProps {
  permits: Permit[];
  role: Role;
  accountId: string;
}

interface ReadState {
  ids: Set<string>;
  pending: Set<string>;
  error: string | null;
}


function isPendingTask(notification: PermitNotification): boolean {
  return notification.kind === 'ut_entry' || notification.kind === 'ut_decision';
}

type StageFilter = 'all' | 'ut_entry' | 'ut_decision';

function AccountNotifications({ permits, role }: NotificationsProps) {
  const [readState, setReadState] = useState<ReadState>({ ids: new Set(), pending: new Set(), error: null });
  const currentReadState = useRef(readState);
  const [saving, setSaving] = useState(false);
  const [readLoading, setReadLoading] = useState(true);
  const saveInFlight = useRef(false);
  const requestSequence = useRef(0);
  const mounted = useRef(false);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [stage, setStage] = useState<StageFilter>('all');
  const notifications = useMemo(() => {
    const derived = deriveNotifications(permits, role, now);
    if (role !== 'safety') return derived;
    // Array.prototype.sort is stable: within each group the chronological order is kept.
    return derived.sort((a, b) => Number(isPendingTask(b)) - Number(isPendingTask(a)));
  }, [permits, role, now]);
  const activeStage = role === 'safety' ? stage : 'all';
  const visible = activeStage === 'all' ? notifications : notifications.filter(notification => notification.kind === activeStage);
  const unread = notifications.filter(notification => !readState.ids.has(notification.id)).length;
  const pendingUT = role === 'safety' ? notifications.filter(isPendingTask).length : 0;

  useEffect(() => {
    mounted.current = true;
    async function load() {
      if (saveInFlight.current) return;
      const sequence = ++requestSequence.current;
      try {
        const result = await api<{ ids: string[] }>('/notifications/read');
        if (!mounted.current || sequence !== requestSequence.current) return;
        const current = currentReadState.current;
        const ids = new Set(result.ids);
        const pending = new Set([...current.pending].filter(id => !ids.has(id)));
        const next = { ids: new Set([...ids, ...pending]), pending, error: pending.size ? 'Sebagian penandaan belum tersimpan. Pilih Simpan status baca lagi.' : null };
        currentReadState.current = next;
        setReadState(next);
      } catch (cause) {
        if (mounted.current && sequence === requestSequence.current) {
          const next = { ...currentReadState.current, error: cause instanceof Error ? cause.message : 'Status baca belum dapat dimuat dari server lokal.' };
          currentReadState.current = next;
          setReadState(next);
        }
      } finally { if (mounted.current && sequence === requestSequence.current) setReadLoading(false); }
    }
    void load();
    const poll = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(poll, 10_000);
    window.addEventListener('focus', poll);
    return () => { mounted.current = false; requestSequence.current += 1; window.clearInterval(timer); window.removeEventListener('focus', poll); };
  }, []);

  useEffect(() => {
    const nextDay = new Date(now);
    nextDay.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setNow(new Date()), Math.max(1, nextDay.getTime() - Date.now() + 100));
    return () => window.clearTimeout(timer);
  }, [now]);

  async function saveReadState(additions = new Set<string>()) {
    const current = currentReadState.current;
    const keptIds = new Set([...current.ids, ...additions].slice(-5000));
    const next = { ids: keptIds, pending: new Set([...current.pending, ...additions].filter(id => keptIds.has(id))), error: null };
    currentReadState.current = next;
    setReadState(next);
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    requestSequence.current += 1;
    setSaving(true);
    try {
      // Each PUT merges server-side; a few passes cover ids dropped by the server bound.
      for (let pass = 0; pass < 4; pass += 1) {
        const result = await api<{ ids: string[] }>('/notifications/read', { method: 'PUT', body: JSON.stringify({ ids: [...currentReadState.current.ids].slice(-5000) }) });
        if (!mounted.current) return;
        const ids = new Set(result.ids);
        const pending = new Set([...currentReadState.current.pending].filter(id => !ids.has(id)));
        const saved = { ids: new Set([...ids, ...pending]), pending, error: null };
        currentReadState.current = saved;
        setReadState(saved);
        if (!pending.size) break;
      }
      if (currentReadState.current.pending.size && mounted.current) {
        const stuck = { ...currentReadState.current, error: 'Sebagian penandaan belum diterima server lokal. Muat ulang halaman lalu tandai kembali.' };
        currentReadState.current = stuck;
        setReadState(stuck);
      }
    } catch (cause) {
      if (mounted.current) {
        const failed = { ...currentReadState.current, error: cause instanceof Error ? cause.message : 'Penandaan belum tersimpan di server lokal.' };
        currentReadState.current = failed;
        setReadState(failed);
      }
    } finally {
      saveInFlight.current = false;
      if (mounted.current) { setSaving(false); setReadLoading(false); }
    }
  }

  function markRead(id: string) {
    void saveReadState(new Set([id]));
  }

  const listPath = role === 'safety' ? '/review/safety' : '/pengajuan';

  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (next) setNow(new Date()); }}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className="notifications-trigger" aria-label={`Notifikasi, ${unread} belum dibaca${pendingUT ? `, ${pendingUT} tindak lanjut UT menunggu` : ''}`} style={{ minHeight: 44, flexWrap: 'wrap' }}>
        <span>Notifikasi ({unread})</span>{pendingUT > 0 && <span>· {pendingUT} menunggu</span>}
      </Button>
    </DialogTrigger>
    <DialogContent className="notifications-dialog" style={{ overflowWrap: 'anywhere' }}>
      <DialogHeader>
        <DialogTitle>Notifikasi permit</DialogTitle>
        <DialogDescription>Notifikasi mengikuti data pengajuan. Status baca disimpan per akun di server lokal; email dan push browser tidak dikirim.</DialogDescription>
      </DialogHeader>
      {readLoading && <p role="status">Memuat status baca dari server lokal...</p>}
      {readState.error && <div className="alert alert-warning" role="alert">
        <p>{readState.error}</p>
        <Button type="button" variant="outline" disabled={saving} style={{ minHeight: 44, marginTop: 10 }} onClick={() => void saveReadState()}>Simpan status baca lagi</Button>
      </div>}
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        {role === 'safety' && <label className="filter-field" htmlFor="notifications-stage">
          <span>Tahap tindak lanjut UT</span>
          <select id="notifications-stage" style={{ minHeight: 44 }} value={stage} onChange={event => setStage(event.target.value as StageFilter)}>
            <option value="all">Semua</option>
            <option value="ut_entry">Menunggu kedatangan</option>
            <option value="ut_decision">Menunggu keputusan</option>
          </select>
        </label>}
        <p className="muted" role="status">{activeStage === 'all'
          ? `${unread} belum dibaca dari ${notifications.length} notifikasi`
          : `${visible.length} dari ${notifications.length} notifikasi ditampilkan · ${unread} belum dibaca`}</p>
        <Button type="button" variant="outline" disabled={!unread || saving} style={{ minHeight: 44 }} onClick={() => void saveReadState(new Set(notifications.map(notification => notification.id)))}>Tandai semua dibaca</Button>
      </div>
      {pendingUT > 0 && <div className="alert" role="status"><strong>{pendingUT} tindak lanjut UT menunggu.</strong><p>Konfirmasikan masuk UT saat armada tiba, lalu catat keputusan angkat unit. Dibaca bukan berarti selesai.</p></div>}
      {visible.length ? <ul className="audit-list" aria-label="Daftar notifikasi permit">
        {visible.map(notification => {
          const isRead = readState.ids.has(notification.id);
          const pending = role === 'safety' && isPendingTask(notification);
          const path = role === 'safety' && (notification.kind === 'submitted' || notification.kind === 'review')
            ? `/review/safety/${encodeURIComponent(notification.permitId)}`
            : `/pengajuan/${encodeURIComponent(notification.permitId)}${pending ? '#operasional-ut' : ''}`;
          const deadline = notification.kind === 'expiring' || notification.kind === 'expired';
          return <li key={notification.id} className="audit-item" style={{ display: 'grid', gap: 10, minWidth: 0 }}>
            <div>
              <p className="muted">{isRead ? 'Sudah dibaca' : 'Belum dibaca'}</p>
              <h3>{notification.title}</h3>
              {pending && <p className="font-semibold">{notification.kind === 'ut_entry' ? 'Menunggu kedatangan armada' : 'Menunggu keputusan angkat unit'}</p>}
            </div>
            <p>{notification.description}</p>
            <p className="muted">{notification.date
              ? <>{deadline ? 'Batas masa permit: ' : 'Tanggal catatan: '}<time dateTime={notification.date}>{new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', ...(deadline ? {} : { timeStyle: 'short' as const }) }).format(new Date(notification.date))}</time></>
              : 'Tanggal kejadian tidak tersedia pada data pengajuan.'}</p>
            <div className="toolbar">
              <Button asChild variant="outline" style={{ minHeight: 44 }}>
                <PortalLink to={path} onClick={event => {
                  if (!isRead) markRead(notification.id);
                  if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) setOpen(false);
                }}>{pending ? 'Buka tindak lanjut UT' : role === 'safety' ? 'Buka pemeriksaan' : 'Buka detail pengajuan'}</PortalLink>
              </Button>
              {!isRead && <Button type="button" variant="ghost" disabled={saving} style={{ minHeight: 44 }} aria-label={`Tandai dibaca: ${notification.title}`} onClick={() => markRead(notification.id)}>Tandai dibaca</Button>}
            </div>
          </li>;
        })}
      </ul> : activeStage !== 'all' && notifications.length ? <div className="empty-state" style={{ padding: '24px 0' }}>
        <h3>Tidak ada tugas pada tahap ini</h3>
        <p>{activeStage === 'ut_entry'
          ? 'Tidak ada armada yang menunggu kedatangan untuk dikonfirmasi masuk UT.'
          : 'Tidak ada armada yang menunggu keputusan setelah masuk UT.'} Filter tahap menyembunyikan {notifications.length} notifikasi lain. Pilih Semua untuk melihatnya.</p>
        <Button type="button" variant="outline" style={{ minHeight: 44 }} onClick={() => setStage('all')}>Tampilkan semua notifikasi ({notifications.length})</Button>
      </div> : <div className="empty-state" style={{ padding: '24px 0' }}>
        <h3>Belum ada notifikasi permit</h3>
        <p>{role === 'vendor'
          ? 'Keputusan pemeriksaan, keputusan operasional UT, dan pengingat akhir masa permit akan muncul dari pengajuan organisasi Anda.'
          : role === 'safety'
            ? 'Tidak ada antrean pemeriksaan, konfirmasi masuk UT, atau keputusan operasional UT yang perlu dicatat.'
            : 'Tidak ada permit mendekati akhir masa, berakhir, atau dicabut pada data saat ini.'}</p>
        <Button asChild variant="outline" style={{ minHeight: 44 }}><PortalLink to={listPath} onClick={() => setOpen(false)}>{role === 'safety' ? 'Buka antrean pemeriksaan' : 'Buka daftar pengajuan'}</PortalLink></Button>
      </div>}
    </DialogContent>
  </Dialog>;
}

export default function Notifications(props: NotificationsProps) {
  return <AccountNotifications key={`${props.accountId}:${props.role}`} {...props}/>;
}
