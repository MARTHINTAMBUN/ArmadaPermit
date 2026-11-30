import type { Permit } from '../types';
import { permitValidity } from './validity';

export type UTFollowUpState = 'awaiting_entry' | 'awaiting_decision' | 'allowed' | 'returned' | 'blocked';

export interface UTFollowUp {
  state: UTFollowUpState;
  label: string;
  /** Real recorded timestamp that started the current stage; null when no stage is pending. */
  since: string | null;
}

export interface PendingUTStage extends UTFollowUp {
  state: 'awaiting_entry' | 'awaiting_decision';
}

const LABELS: Record<UTFollowUpState, string> = {
  awaiting_entry: 'Menunggu kedatangan',
  awaiting_decision: 'Menunggu keputusan',
  allowed: 'Diizinkan memuat',
  returned: 'Dikembalikan',
  blocked: 'Tidak dapat dikonfirmasi',
};

export function utFollowUp(permit: Permit, now = new Date()): UTFollowUp | null {
  if (permit.status !== 'issued') return null;
  const validity = permitValidity(permit, now).state;
  const valid = validity === 'active' || validity === 'expiring';
  // A recorded approval is historical evidence, not loading permission after expiry or revocation.
  if (permit.utDecision?.status === 'allowed' && !valid) {
    return { state: 'blocked', label: 'Izin memuat tidak berlaku', since: null };
  }
  if (permit.utDecision) {
    return { state: permit.utDecision.status, label: LABELS[permit.utDecision.status], since: null };
  }
  if (permit.utEntry) return { state: 'awaiting_decision', label: LABELS.awaiting_decision, since: permit.utEntry.recordedAt };
  if (valid) {
    return { state: 'awaiting_entry', label: LABELS.awaiting_entry, since: permit.issuedAt ?? null };
  }
  return { state: 'blocked', label: LABELS.blocked, since: null };
}

export function pendingUTStage(permit: Permit, now = new Date()): PendingUTStage | null {
  const stage = utFollowUp(permit, now);
  return stage?.state === 'awaiting_entry' || stage?.state === 'awaiting_decision' ? stage as PendingUTStage : null;
}
