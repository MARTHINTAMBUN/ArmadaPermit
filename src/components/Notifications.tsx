import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  BellRing,
  CheckCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  FilePenLine,
  Gavel,
  ListFilter,
  RefreshCw,
  Send,
  ShieldX,
  TimerOff,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import type { Permit, Role } from '../types';
import { deriveNotifications, type NotificationKind, type PermitNotification } from '../lib/notifications';
import { PortalLink } from './PortalLink';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog';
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

type KindTone = 'amber' | 'red' | 'green' | 'blue' | 'gold' | 'navy';

const kindIcons: Record<NotificationKind, LucideIcon> = {
  revision: FilePenLine,
  rejected: CircleX,
  issued: BadgeCheck,
  submitted: Send,
  review: ClipboardCheck,
  ut_entry: Truck,
  ut_decision: Gavel,
  expiring: Clock,
  expired: TimerOff,
  revoked: ShieldX,
};

const kindTones: Record<NotificationKind, KindTone> = {
  revision: 'amber',
  rejected: 'red',
  issued: 'green',
  submitted: 'blue',
  review: 'blue',
  ut_entry: 'gold',
  ut_decision: 'navy',
  expiring: 'amber',
  expired: 'amber',
  revoked: 'red',
};

const stageOptions: Array<{ value: StageFilter; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'ut_entry', label: 'Menunggu kedatangan' },
  { value: 'ut_decision', label: 'Menunggu keputusan' },
];

const relativeFormatter = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' });
const absoluteFormatter = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeStyle: 'short' });
const relativeUnits: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 1000 * 60 * 60 * 24 * 365],
  ['month', 1000 * 60 * 60 * 24 * 30],
  ['week', 1000 * 60 * 60 * 24 * 7],
  ['day', 1000 * 60 * 60 * 24],
  ['hour', 1000 * 60 * 60],
  ['minute', 1000 * 60],
];

function relativeTime(value: string, now: Date): string {
  const date = new Date(value);
  const delta = date.getTime() - now.getTime();
  const absolute = Math.abs(delta);
  if (absolute < 60_000) return 'Hari ini';
  const [unit, size] = relativeUnits.find(([, unitSize]) => absolute >= unitSize) ?? ['minute', 60_000];
  const label = relativeFormatter.format(Math.round(delta / size), unit);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function LoadingSkeleton() {
  return <div className="notif-skeleton" aria-busy="true">
    <p className="notif-visually-hidden" role="status">Memuat status baca dari server lokal...</p>
    {[0, 1, 2].map(row => <div key={row} className="notif-skeleton-row" aria-hidden="true">
      <span className="notif-skeleton-icon"/>
      <span className="notif-skeleton-lines"><span/><span/></span>
    </div>)}
  </div>;
}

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
  const statusText = saving
    ? 'Menyimpan status baca...'
    : readLoading
      ? 'Memuat status baca...'
      : readState.error
        ? 'Status baca perlu disinkronkan'
        : 'Status baca tersimpan per akun';

  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (next) setNow(new Date()); }}>
    <DialogTrigger asChild>
      <Button
        type="button"
        variant="outline"
        className="notifications-trigger"
        aria-label={`Notifikasi, ${unread} belum dibaca${pendingUT ? `, ${pendingUT} tindak lanjut UT menunggu` : ''}`}
      >
        <Bell size={18} aria-hidden="true"/>
        <span className="notifications-trigger-label">Notifikasi</span>
        {unread > 0 && <span className="notifications-count" aria-hidden="true">{unread}</span>}
      </Button>
    </DialogTrigger>
    <DialogContent className="notifications-sheet">
      <header className="notif-head">
        <div className="notif-head-title">
          <span className="notif-head-icon" aria-hidden="true"><BellRing size={18}/></span>
          <div className="notif-head-copy">
            <DialogTitle className="notif-title">Notifikasi permit</DialogTitle>
            <DialogDescription className="notif-description">Notifikasi mengikuti data pengajuan. Status baca disimpan per akun di server lokal; email dan push browser tidak dikirim.</DialogDescription>
          </div>
        </div>
        <div className="notif-head-actions">
          <p className="notif-status" role="status" aria-atomic="true">
            <span className={`notif-status-dot${unread ? ' is-active' : ''}`} aria-hidden="true"/>
            <strong>{unread}</strong> belum dibaca
          </p>
          <Button type="button" variant="outline" className="notif-mark-all" disabled={!unread || saving} onClick={() => void saveReadState(new Set(notifications.map(notification => notification.id)))}>Tandai semua dibaca</Button>
        </div>
      </header>

      <div className="notif-body">
        {role === 'safety' && <div className="notif-filters">
          <div className="notif-segment" role="group" aria-label="Saring tahap tindak lanjut UT">
            {stageOptions.map(option => <button
              key={option.value}
              type="button"
              className="notif-segment-button"
              aria-pressed={stage === option.value}
              onClick={() => setStage(option.value)}
            >{option.label}</button>)}
          </div>
        </div>}
        {notifications.length > 0 && <p className="notif-summary">{activeStage === 'all'
          ? `${unread} belum dibaca dari ${notifications.length} notifikasi`
          : `Menampilkan ${visible.length} dari ${notifications.length} notifikasi · ${unread} belum dibaca`}</p>}

        {readState.error && <div className="notif-alert" role="alert">
          <RefreshCw size={18} aria-hidden="true"/>
          <div>
            <p>{readState.error}</p>
            <Button type="button" variant="outline" className="notif-retry" disabled={saving} onClick={() => void saveReadState()}>Simpan status baca lagi</Button>
          </div>
        </div>}

        {pendingUT > 0 && <div className="notif-notice" role="status">
          <Truck size={16} aria-hidden="true"/>
          <p><strong>{pendingUT} tindak lanjut UT menunggu.</strong> Konfirmasikan masuk UT saat armada tiba, lalu catat keputusan angkat unit. Dibaca bukan berarti selesai.</p>
        </div>}

        {readLoading ? <LoadingSkeleton/> : visible.length ? <ul className="notif-list" aria-label="Daftar notifikasi permit">
          {visible.map(notification => {
            const isRead = readState.ids.has(notification.id);
            const pending = role === 'safety' && isPendingTask(notification);
            const path = role === 'safety' && (notification.kind === 'submitted' || notification.kind === 'review')
              ? `/review/safety/${encodeURIComponent(notification.permitId)}`
              : `/pengajuan/${encodeURIComponent(notification.permitId)}${pending ? '#operasional-ut' : ''}`;
            const deadline = notification.kind === 'expiring' || notification.kind === 'expired';
            const Icon = kindIcons[notification.kind];
            const tone = kindTones[notification.kind];
            const relative = notification.date ? relativeTime(notification.date, now) : null;
            const absolute = notification.date ? absoluteFormatter.format(new Date(notification.date)) : null;
            const dateTitle = absolute ? `${deadline ? 'Batas masa permit' : 'Tanggal catatan'}: ${absolute}` : undefined;
            return <li key={notification.id} className={`notif-item${isRead ? '' : ' is-unread'}`}>
              <span className={`notif-kind notif-kind--${tone}`} aria-hidden="true"><Icon size={18}/></span>
              <div className="notif-main">
                <div className="notif-meta">
                  {!isRead && <span className="notif-unread"><span className="notif-dot" aria-hidden="true"/>Belum dibaca</span>}
                  {pending && <span className={`notif-stage notif-stage--${notification.kind}`}>{notification.kind === 'ut_entry' ? 'Menunggu kedatangan armada' : 'Menunggu keputusan angkat unit'}</span>}
                  {notification.date && relative
                    ? <time className="notif-time" dateTime={notification.date} title={dateTitle}>{relative}</time>
                    : <span className="notif-time">Tanggal tidak tersedia</span>}
                </div>
                <h3 className="notif-title-item">{notification.title}</h3>
                <p className="notif-description-item">{notification.description}</p>
                <div className="notif-actions">
                  <Button asChild variant="outline" className="notif-action-primary">
                    <PortalLink to={path} onClick={event => {
                      if (!isRead) markRead(notification.id);
                      if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) setOpen(false);
                    }}>{pending ? 'Buka tindak lanjut UT' : role === 'safety' ? 'Buka pemeriksaan' : 'Buka detail pengajuan'}</PortalLink>
                  </Button>
                  {!isRead && <Button type="button" variant="ghost" className="notif-action-secondary" disabled={saving} aria-label={`Tandai dibaca: ${notification.title}`} onClick={() => markRead(notification.id)}>Tandai dibaca</Button>}
                </div>
              </div>
            </li>;
          })}
        </ul> : activeStage !== 'all' && notifications.length ? <div className="notif-empty">
          <span className="notif-empty-icon" aria-hidden="true"><ListFilter size={24}/></span>
          <h3>Tidak ada tugas pada tahap ini</h3>
          <p>{activeStage === 'ut_entry'
            ? 'Tidak ada armada yang menunggu kedatangan untuk dikonfirmasi masuk UT.'
            : 'Tidak ada armada yang menunggu keputusan setelah masuk UT.'} Filter menyembunyikan {notifications.length} notifikasi lain.</p>
          <Button type="button" variant="outline" className="notif-empty-action" onClick={() => setStage('all')}>Tampilkan semua notifikasi ({notifications.length})</Button>
        </div> : <div className="notif-empty notif-empty--default">
          <span className="notif-empty-icon" aria-hidden="true"><CheckCheck size={24}/></span>
          <h3>Belum ada notifikasi permit</h3>
          <p>{role === 'vendor'
            ? 'Keputusan pemeriksaan, keputusan operasional UT, dan pengingat akhir masa permit akan muncul di sini.'
            : role === 'safety'
              ? 'Tidak ada antrean pemeriksaan, konfirmasi masuk UT, atau keputusan operasional UT yang perlu dicatat saat ini.'
              : 'Tidak ada permit yang mendekati akhir masa, berakhir, atau dicabut pada data saat ini.'}</p>
          <Button asChild variant="outline" className="notif-empty-action">
            <PortalLink to={listPath} onClick={() => setOpen(false)}>{role === 'safety' ? 'Buka antrean pemeriksaan' : 'Buka daftar pengajuan'}</PortalLink>
          </Button>
        </div>}
      </div>

      <footer className="notif-foot">
        <p className="notif-foot-status" role="status">{statusText}</p>
        <p className="notif-foot-meta">{notifications.length} notifikasi</p>
      </footer>
    </DialogContent>
  </Dialog>;
}

export default function Notifications(props: NotificationsProps) {
  return <AccountNotifications key={`${props.accountId}:${props.role}`} {...props}/>;
}
