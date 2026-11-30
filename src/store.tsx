import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { api } from './lib/api';
import type { ArmadaInfo, NumberConfig, Permit, Review, Role, SignatureConsent, UTDecisionInput } from './types';

interface PermitState { permits: Permit[]; config: NumberConfig }
interface PermitResponse extends PermitState { permit?: Permit }
export interface AppContext extends PermitState {
  role: Role;
  ready: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setConfig: (config: NumberConfig) => Promise<void>;
  saveDraft: (info: ArmadaInfo, checklist: Permit['checklist'], id?: string, expectedUpdatedAt?: string) => Promise<Permit>;
  submitPermit: (id: string, signature: SignatureConsent, expectedUpdatedAt?: string) => Promise<void>;
  startReview: (id: string, expectedUpdatedAt?: string) => Promise<void>;
  decide: (id: string, decision: 'approve' | 'revision' | 'reject', review: Review, signature?: SignatureConsent, code?: string, expectedUpdatedAt?: string) => Promise<void>;
  renewPermit: (id: string, expectedUpdatedAt?: string) => Promise<Permit>;
  revokePermit: (id: string, reason: string, expectedUpdatedAt?: string) => Promise<void>;
  confirmUTEntry: (id: string, note: string, expectedUpdatedAt: string) => Promise<void>;
  decideUTOperation: (id: string, input: UTDecisionInput, expectedUpdatedAt: string) => Promise<void>;
}
const EMPTY: PermitState = { permits: [], config: { pattern: '', codes: [] } };
const Context = createContext<AppContext | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { account } = useAuth();
  const identity = account ? `${account.id}:${account.role}:${account.organizationId ?? ''}` : '';
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const [snapshot, setSnapshot] = useState({ identity: '', ready: false, ...EMPTY });
  const current = useRef(snapshot);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  const mutating = useRef(false);

  function apply(data: PermitState, owner: string) {
    const next = { ...data, identity: owner, ready: true };
    current.current = next;
    setSnapshot(next);
    setError(null);
  }
  async function refresh() {
    const owner = identityRef.current;
    if (!owner || mutating.current) return;
    const request = ++sequence.current;
    setLoading(true);
    try {
      const data = await api<PermitState>('/permits');
      if (request === sequence.current && owner === identityRef.current) apply(data, owner);
    } catch (cause) {
      if (request === sequence.current && owner === identityRef.current) setError(cause instanceof Error ? cause.message : 'Pengajuan tidak dapat dimuat dari server lokal.');
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    sequence.current += 1;
    const empty = { identity, ready: false, ...EMPTY };
    current.current = empty;
    setSnapshot(empty);
    setError(null);
    setLoading(false);
    if (!identity) return;
    void refresh();
    const onFocus = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(onFocus, 10_000);
    window.addEventListener('focus', onFocus);
    return () => {
      sequence.current += 1;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
    // Session identity, not the refreshed account object, owns the workspace lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity]);

  function version(id: string, expected?: string): string {
    if (expected !== undefined) return expected;
    if (current.current.identity !== identityRef.current) throw new Error('Ruang kerja berubah. Muat ulang data sebelum melanjutkan.');
    const permit = current.current.permits.find(item => item.id === id);
    if (!permit) throw new Error('Pengajuan tidak ditemukan atau tidak dapat diakses oleh akun ini.');
    return permit.updatedAt;
  }
  async function command(body: Record<string, unknown>): Promise<PermitResponse> {
    const owner = identityRef.current;
    if (!owner) throw new Error('Masuk kembali untuk menyimpan perubahan.');
    if (mutating.current) throw new Error('Perubahan sebelumnya masih disimpan. Tunggu sampai selesai.');
    mutating.current = true;
    sequence.current += 1;
    try {
      const result = await api<PermitResponse>('/permits/action', { method: 'POST', body: JSON.stringify(body) });
      if (owner !== identityRef.current) throw new Error('Akun berubah selama penyimpanan. Muat ulang ruang kerja akun aktif.');
      apply(result, owner);
      return result;
    } catch (cause) {
      if (owner === identityRef.current) setError(cause instanceof Error ? cause.message : 'Perubahan belum tersimpan di server lokal.');
      throw cause;
    } finally { mutating.current = false; setLoading(false); }
  }
  function returnedPermit(result: PermitResponse): Permit {
    if (!result.permit) throw new Error('Server tidak mengembalikan pengajuan tersimpan. Muat ulang data sebelum melanjutkan.');
    return result.permit;
  }
  const state = snapshot.identity === identity ? snapshot : { identity, ready: false, ...EMPTY };
  const value: AppContext = {
    permits: state.permits, config: state.config, ready: state.ready, loading, error, refresh, role: account?.role ?? 'vendor',
    async setConfig(config) { await command({ action: 'setConfig', config }); },
    async saveDraft(info, checklist, id, expectedUpdatedAt) {
      return returnedPermit(await command({ action: 'saveDraft', info, checklist, id, expectedUpdatedAt: id ? version(id, expectedUpdatedAt) : undefined }));
    },
    async submitPermit(id, signature, expectedUpdatedAt) { await command({ action: 'submitPermit', id, signature, expectedUpdatedAt: version(id, expectedUpdatedAt) }); },
    async startReview(id, expectedUpdatedAt) { await command({ action: 'startReview', id, expectedUpdatedAt: version(id, expectedUpdatedAt) }); },
    async decide(id, decision, review, signature, code, expectedUpdatedAt) { await command({ action: 'decide', id, decision, review, signature, code, expectedUpdatedAt: version(id, expectedUpdatedAt) }); },
    async renewPermit(id, expectedUpdatedAt) { return returnedPermit(await command({ action: 'renewPermit', id, expectedUpdatedAt: version(id, expectedUpdatedAt) })); },
    async revokePermit(id, reason, expectedUpdatedAt) { await command({ action: 'revokePermit', id, reason, expectedUpdatedAt: version(id, expectedUpdatedAt) }); },
    async confirmUTEntry(id, note, expectedUpdatedAt) { await command({ action: 'confirmUTEntry', id, note, expectedUpdatedAt }); },
    async decideUTOperation(id, input, expectedUpdatedAt) { await command({ action: 'decideUTOperation', id, input, expectedUpdatedAt }); },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useApp() {
  const context = useContext(Context);
  if (!context) throw new Error('AppProvider diperlukan.');
  return context;
}
