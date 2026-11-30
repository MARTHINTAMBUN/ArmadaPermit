import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { useAuth } from './auth';
import { api, ApiError } from './lib/api';
import type { Role } from './types';

export interface DirectoryAccount { id: string; email: string; name: string; role: Role; organizationId?: string; active: boolean }
export interface Organization { id: string; name: string; active: boolean }
export interface Yard { id: string; name: string; active: boolean }
export interface AccountInput { email: string; name: string; role: Role; organizationId?: string; password?: string }
export interface DirectoryState { accounts: DirectoryAccount[]; organizations: Organization[]; yards: Yard[] }
export type DirectoryAction = 'addAccount' | 'updateAccount' | 'setAccountActive' | 'addOrganization' | 'updateOrganization' | 'setOrganizationActive' | 'addYard' | 'updateYard' | 'setYardActive';
export interface DirectoryContextValue extends DirectoryState {
  /** True only after a successful initial snapshot for the current account. */
  ready: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  addAccount: (input: AccountInput) => Promise<void>;
  updateAccount: (id: string, input: AccountInput) => Promise<void>;
  setAccountActive: (id: string, active: boolean) => Promise<void>;
  addOrganization: (name: string) => Promise<void>;
  updateOrganization: (id: string, name: string) => Promise<void>;
  setOrganizationActive: (id: string, active: boolean) => Promise<void>;
  addYard: (name: string) => Promise<void>;
  updateYard: (id: string, name: string) => Promise<void>;
  setYardActive: (id: string, active: boolean) => Promise<void>;
}
const namedRecordSchema = z.object({ id: z.string().min(1).max(160), name: z.string().trim().min(1).max(120), active: z.boolean() }).strict();
export const directorySchema = z.object({
  accounts: z.array(z.object({ id: z.string().min(1).max(160), email: z.string().email().max(254), name: z.string().trim().min(1).max(120), role: z.enum(['vendor', 'safety', 'admin']), organizationId: z.string().min(1).max(160).optional(), active: z.boolean() }).strict()).max(10000),
  organizations: z.array(namedRecordSchema).max(10000),
  yards: z.array(namedRecordSchema).max(10000),
}).strict();
export function parseDirectorySnapshot(value: unknown): DirectoryState {
  return directorySchema.parse(value);
}
/** Polling refreshes must never overwrite a newer mutation snapshot. */
interface Tickets { read: number; write: number }
const EMPTY: DirectoryState = { accounts: [], organizations: [], yards: [] };
const POLL_MS = 10_000;
const Context = createContext<DirectoryContextValue | null>(null);

export function DirectoryProvider({ children }: { children: ReactNode }) {
  const { account, loading: authLoading } = useAuth();
  const accountId = account?.id ?? null;
  const accountRole = account?.role;
  const organizationId = account?.organizationId;
  const [state, setState] = useState<DirectoryState>(EMPTY);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tickets = useRef<Tickets>({ read: 0, write: 0 });

  const apply = useCallback((snapshot: DirectoryState, forAccount: string | null) => {
    setState(snapshot);
    setReadyFor(forAccount);
    setError(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const writeTicket = tickets.current.write;
    const ticket = ++tickets.current.read;
    setLoading(true);
    try {
      const snapshot = parseDirectorySnapshot(await api('/api/directory'));
      if (ticket !== tickets.current.read || writeTicket !== tickets.current.write) return;
      apply(snapshot, accountId);
    } catch (cause) {
      if (ticket !== tickets.current.read || writeTicket !== tickets.current.write) return;
      if (cause instanceof ApiError && cause.status === 401) return;
      setError(cause instanceof Error ? cause.message : 'Direktori tidak dapat dimuat dari server lokal. Coba lagi.');
    } finally {
      if (ticket === tickets.current.read) setLoading(false);
    }
  }, [accountId, apply]);

  useEffect(() => {
    if (authLoading) return;
    if (!accountId) {
      tickets.current = { read: tickets.current.read + 1, write: tickets.current.write };
      setState(EMPTY);
      setReadyFor(null);
      setError(null);
      setLoading(false);
      return;
    }
    let active = true;
    setReadyFor(current => current === accountId ? current : null);
    void refresh();
    const poll = () => { if (active && readyForRef.current === accountId && !document.hidden) void refresh(); };
    const timer = window.setInterval(poll, POLL_MS);
    window.addEventListener('focus', poll);
    const expire = () => {
      if (!active) return;
      tickets.current = { read: tickets.current.read + 1, write: tickets.current.write };
      setState(EMPTY);
      setReadyFor(null);
      setError(null);
      setLoading(false);
    };
    window.addEventListener('armada:unauthorized', expire);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
      window.removeEventListener('armada:unauthorized', expire);
    };
  }, [accountId, authLoading, refresh]);

  const readyForRef = useRef<string | null>(readyFor);
  readyForRef.current = readyFor;

  // A vendor moved to another organization sees a different directory scope; refresh without unmounting editors.
  const scope = `${accountRole ?? ''}:${organizationId ?? ''}`;
  const firstScope = useRef(scope);
  useEffect(() => {
    if (firstScope.current === scope || !accountId || authLoading) return;
    firstScope.current = scope;
    void refresh();
  }, [scope, accountId, authLoading, refresh]);

  async function mutate(body: { action: DirectoryAction; id?: string; input?: AccountInput; name?: string; active?: boolean }): Promise<void> {
    const snapshot = parseDirectorySnapshot(await api('/api/directory/action', { method: 'POST', body: JSON.stringify(body) }));
    // Mutations are authoritative: bump both tickets so in-flight reads cannot overwrite this snapshot.
    tickets.current = { read: tickets.current.read + 1, write: tickets.current.write + 1 };
    apply(snapshot, accountId);
    setLoading(false);
  }

  const value: DirectoryContextValue = {
    ...state,
    ready: Boolean(accountId) && readyFor === accountId,
    loading,
    error,
    refresh,
    async addAccount(input) { await mutate({ action: 'addAccount', input }); },
    async updateAccount(id, input) { await mutate({ action: 'updateAccount', id, input }); },
    async setAccountActive(id, active) { await mutate({ action: 'setAccountActive', id, active }); },
    async addOrganization(name) { await mutate({ action: 'addOrganization', name }); },
    async updateOrganization(id, name) { await mutate({ action: 'updateOrganization', id, name }); },
    async setOrganizationActive(id, active) { await mutate({ action: 'setOrganizationActive', id, active }); },
    async addYard(name) { await mutate({ action: 'addYard', name }); },
    async updateYard(id, name) { await mutate({ action: 'updateYard', id, name }); },
    async setYardActive(id, active) { await mutate({ action: 'setYardActive', id, active }); },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useDirectory(): DirectoryContextValue {
  const context = useContext(Context);
  if (!context) throw new Error('DirectoryProvider diperlukan.');
  return context;
}
