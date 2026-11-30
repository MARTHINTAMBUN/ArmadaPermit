import type { Permit, Role } from '../types';
import { permitValidity } from './validity';

export type NotificationKind = 'revision' | 'rejected' | 'issued' | 'submitted' | 'review' | 'ut_entry' | 'ut_decision' | 'expiring' | 'expired' | 'revoked';

export interface PermitNotification {
  id: string;
  title: string;
  description: string;
  permitId: string;
  kind: NotificationKind;
  date: string | null;
}

const decisionKinds: Record<string, 'revision' | 'rejected' | 'issued' | 'ut_decision'> = {
  'Revisi diminta': 'revision',
  'Pengajuan ditolak': 'rejected',
  'Disetujui & permit diterbitkan': 'issued',
  'Keputusan operasional UT dicatat': 'ut_decision',
  'Keputusan operasional UT diperbarui': 'ut_decision',
};

const titles: Record<NotificationKind, string> = {
  revision: 'Revisi diminta',
  rejected: 'Pengajuan ditolak',
  issued: 'Permit diterbitkan',
  submitted: 'Pengajuan menunggu pemeriksaan',
  review: 'Pemeriksaan Safety / Pre-Delivery berlangsung',
  ut_entry: 'Konfirmasi masuk UT diperlukan',
  ut_decision: 'Keputusan operasional UT',
  expiring: 'Masa permit segera berakhir',
  expired: 'Masa permit telah berakhir',
  revoked: 'Permit dicabut',
};

function recordedDate(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Permits must already be scoped to the signed-in account's organization and role. */
export function deriveNotifications(permits: readonly Permit[], role: Role, now = new Date()): PermitNotification[] {
  const notifications = new Map<string, PermitNotification>();

  for (const permit of permits) {
    const identity = [permit.number, permit.plate, permit.vendor].filter(Boolean).join(' · ');
    function add(kind: NotificationKind, token: string, date: string | null, detail: string) {
      const id = JSON.stringify([permit.id, kind, token]);
      notifications.set(id, {
        id,
        title: `${permit.number}: ${titles[kind]}`,
        description: detail ? `${identity}. ${detail}` : identity,
        permitId: permit.id,
        kind,
        date,
      });
    }

    if (role === 'vendor') {
      const recordedKinds = new Set<NotificationKind>();
      for (const entry of permit.history) {
        const kind = Object.hasOwn(decisionKinds, entry.action) ? decisionKinds[entry.action] : undefined;
        if (!kind) continue;
        recordedKinds.add(kind);
        const token = entry.id || JSON.stringify([entry.date, entry.actor, entry.action, entry.note]);
        add(kind, token, recordedDate(entry.date), entry.note);
      }
      if (['revision', 'rejected', 'issued'].includes(permit.status)) {
        const kind = permit.status as 'revision' | 'rejected' | 'issued';
        if (!recordedKinds.has(kind)) {
          const date = kind === 'issued' ? recordedDate(permit.issuedAt) : null;
          const note = kind === 'revision' ? permit.revisionReason : kind === 'rejected' ? permit.safety?.note : permit.permitNumber;
          add(kind, `status:${date || 'current'}`, date, note || 'Lihat detail pengajuan untuk membaca status yang tercatat.');
        }
      }
    }

    if (role === 'safety' && (permit.status === 'submitted' || permit.status === 'safety_review')) {
      const kind = permit.status === 'submitted' ? 'submitted' : 'review';
      const action = kind === 'submitted' ? 'Pengajuan dikirim' : 'Review Safety / Pre-Delivery dimulai';
      let entry: Permit['history'][number] | undefined;
      for (let index = permit.history.length - 1; index >= 0; index--) {
        if (permit.history[index].action === action) {
          entry = permit.history[index];
          break;
        }
      }
      const token = entry ? entry.id || JSON.stringify([entry.date, entry.actor, entry.action, entry.note]) : 'current';
      add(kind, token, recordedDate(entry?.date), kind === 'submitted'
        ? 'Buka pengajuan untuk memulai pemeriksaan.'
        : 'Buka pemeriksaan untuk melanjutkan checklist dan keputusan.');
    }

    if (role === 'safety' && permit.status === 'issued' && !permit.utDecision) {
      const validity = permitValidity(permit, now);
      const valid = validity.state === 'active' || validity.state === 'expiring';
      const sharedTask = 'Salah satu petugas Safety atau Pre-Delivery cukup mencatat pada detail pengajuan. Menandai dibaca tidak menyelesaikan tugas ini.';
      if (permit.utEntry) {
        add('ut_decision', permit.utEntry.recordedAt, recordedDate(permit.utEntry.recordedAt),
          `${valid
            ? 'Masuk UT sudah dicatat. Tentukan apakah armada diizinkan memuat / mengangkut unit atau dikembalikan dengan alasan.'
            : 'Masuk UT sudah dicatat, tetapi permit tidak berlaku. Hanya keputusan armada dikembalikan dengan alasan yang dapat dicatat; bukan izin memuat / mengangkut unit.'} ${sharedTask}`);
      } else if (valid) {
        add('ut_entry', permit.issuedAt || 'issued', recordedDate(permit.issuedAt),
          `Permit hanya mengizinkan masuk UT, bukan memuat / mengangkut unit. Konfirmasikan masuk UT hanya setelah armada benar-benar masuk. ${sharedTask}`);
      }
    }

    if (role === 'vendor' || role === 'admin') {
      const validity = permitValidity(permit, now);
      if ((validity.state === 'expiring' || validity.state === 'expired') && validity.validUntil) {
        const deadline = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(validity.validUntil));
        const detail = validity.state === 'expired'
          ? `Batas masa permit tercatat ${deadline}. ${role === 'vendor' ? 'Buka detail untuk membuat pengajuan perpanjangan.' : 'Buka detail untuk memantau tindak lanjut.'}`
          : `Batas masa permit tercatat ${deadline} (${validity.daysRemaining === 0 ? 'hari ini' : `${validity.daysRemaining} hari lagi`}).`;
        add(validity.state, validity.validUntil, validity.validUntil, detail);
      }
      if (validity.state === 'revoked') {
        add('revoked', permit.revokedAt || 'current', recordedDate(permit.revokedAt), permit.revocationReason || 'Lihat detail dan riwayat pencabutan permit.');
      }
    }
  }

  return [...notifications.values()].sort((a, b) => {
    const dateOrder = (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0);
    return dateOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}
