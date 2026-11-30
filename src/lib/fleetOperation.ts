import type { AuditEntry, Permit, UTDecisionInput, UTDecisionStatus } from '../types';
import { permitValidity } from './validity';

export const UT_DECISION_LABELS: Record<UTDecisionStatus, string> = {
  allowed: 'Diizinkan memuat / mengangkut unit',
  returned: 'Armada dikembalikan',
};

function requireOfficer(permit: Permit, entry: AuditEntry) {
  if (entry.role !== 'safety') throw new Error('Hanya Safety / Pre-Delivery yang dapat mencatat masuk dan keputusan UT.');
  if (permit.status !== 'issued') throw new Error('Permit izin masuk UT harus diterbitkan terlebih dahulu.');
}

function requireValidPermit(permit: Permit, date: string) {
  const validity = permitValidity(permit, new Date(date));
  if (validity.state !== 'active' && validity.state !== 'expiring') {
    throw new Error('Permit tidak aktif. Masuk UT atau izin memuat tidak dapat dikonfirmasi.');
  }
}

export function recordUTEntry(permit: Permit, note: string, entry: AuditEntry): Permit {
  requireOfficer(permit, entry);
  requireValidPermit(permit, entry.date);
  if (permit.utEntry) throw new Error('Armada sudah tercatat masuk UT. Lanjutkan ke keputusan operasional.');
  const trimmed = note.trim();
  if (trimmed.length > 1000) throw new Error('Catatan masuk UT maksimal 1000 karakter.');
  return {
    ...permit,
    utEntry: { note: trimmed, recordedAt: entry.date, recordedBy: entry.actor },
    updatedAt: entry.date,
    history: [...permit.history, { ...entry, action: 'Armada masuk UT dikonfirmasi', note: `${trimmed ? `${trimmed} ` : ''}Masuk UT bukan persetujuan memuat / mengangkut unit.` }],
  };
}

export function recordUTDecision(permit: Permit, input: UTDecisionInput, entry: AuditEntry): Permit {
  requireOfficer(permit, entry);
  if (!permit.utEntry) throw new Error('Konfirmasi armada sudah masuk UT sebelum mengambil keputusan operasional.');
  if (!Object.hasOwn(UT_DECISION_LABELS, input.status)) throw new Error('Pilih keputusan operasional UT yang tersedia.');
  if (input.status === 'allowed') requireValidPermit(permit, entry.date);
  const note = input.note.trim();
  if (note.length > 1000) throw new Error('Catatan keputusan UT maksimal 1000 karakter.');
  const previous = permit.utDecision;
  if ((input.status === 'returned' || previous) && note.length < 10) throw new Error('Alasan pengembalian atau perubahan keputusan wajib diisi, minimal 10 karakter.');
  if (previous?.status === input.status && previous.note === note) throw new Error('Tidak ada perubahan keputusan atau catatan untuk disimpan.');
  const prior = previous ? `Sebelumnya: ${UT_DECISION_LABELS[previous.status]}. ` : '';
  return {
    ...permit,
    utDecision: { status: input.status, note, recordedAt: entry.date, recordedBy: entry.actor },
    updatedAt: entry.date,
    history: [...permit.history, {
      ...entry,
      action: previous ? 'Keputusan operasional UT diperbarui' : 'Keputusan operasional UT dicatat',
      note: `${prior}${UT_DECISION_LABELS[input.status]}.${note ? ` ${note}` : ''} Keputusan bukan bukti unit telah diangkut. Penerbitan dan pencabutan permit tidak berubah.`,
    }],
  };
}
