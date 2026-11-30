import { createContext, startTransition, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from './lib/api';
import type { Role } from './types';
import type { DirectoryAccount } from './directory';
import { useNavigationGuard } from './navigation';

export function roleHome(role: Role): string {
  switch (role) {
    case 'vendor': return '/portal/pengajuan';
    case 'safety': return '/portal/review/safety';
    case 'admin': return '/admin';
  }
}
export function canAccessPath(role: Role, path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return false;
  const pathname = path.split(/[?#]/)[0].replace(/\/$/, '');
  if (role === 'admin') return pathname === '/admin' || pathname.startsWith('/admin/');
  if (pathname !== '/portal' && !pathname.startsWith('/portal/')) return false;
  if (pathname.startsWith('/portal/review/')) return pathname === `/portal/review/${role}` || pathname.startsWith(`/portal/review/${role}/`);
  if (pathname === '/portal/pengajuan/baru' || /^\/portal\/pengajuan\/[^/]+\/edit$/.test(pathname)) return role === 'vendor';
  if (role !== 'vendor') return true;
  return pathname === '/portal' || /^\/portal\/pengajuan(?:\/[^/]+)?$/.test(pathname) || /^\/portal\/permit\/[^/]+$/.test(pathname);
}
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
export interface AuthContextValue {
  account: DirectoryAccount | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<DirectoryAccount>;
  logout: () => void;
  refresh: () => Promise<DirectoryAccount | null>;
}
interface SessionResponse { account: DirectoryAccount | null }
const POLL_MS = 10_000;
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { requestLeave, runWithoutGuard } = useNavigationGuard();
  const navigate = useNavigate();
  const [account, setAccount] = useState<DirectoryAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const currentAccount = useRef<DirectoryAccount | null>(null);
  const loggingIn = useRef(false);
  const loggingOut = useRef(false);
  currentAccount.current = account;

  async function refresh(): Promise<DirectoryAccount | null> {
    const sequence = ++request.current;
    try {
      const session = await api<SessionResponse>('/api/session');
      if (sequence !== request.current) return currentAccount.current;
      const next = session.account ?? null;
      setAccount(next);
      setError(null);
      return next;
    } catch (cause) {
      if (sequence !== request.current) return currentAccount.current;
      if (cause instanceof ApiError && cause.status === 401) return currentAccount.current;
      setError(cause instanceof Error ? cause.message : 'Sesi tidak dapat diperiksa. Periksa server lokal lalu muat ulang halaman.');
      return currentAccount.current;
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void refresh();
    const poll = () => { if (active && currentAccount.current && !loggingOut.current && !document.hidden) void refresh(); };
    const timer = window.setInterval(poll, POLL_MS);
    window.addEventListener('focus', poll);
    const expire = () => {
      if (!active) return;
      request.current += 1;
      setAccount(null);
      setLoading(false);
      if (loggingIn.current) return;
      setError('Sesi Anda telah berakhir atau akun dinonaktifkan. Silakan masuk kembali.');
    };
    window.addEventListener('armada:unauthorized', expire);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
      window.removeEventListener('armada:unauthorized', expire);
    };
    // The poll reads only refs, so the subscription must not restart on every session response.
  }, []);

  async function login(email: string, password: string): Promise<DirectoryAccount> {
    loggingIn.current = true;
    try {
      const session = await api<SessionResponse>('/api/login', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) });
      if (!session.account) throw new Error('Server lokal tidak mengembalikan akun. Coba masuk kembali.');
      request.current += 1;
      setAccount(session.account);
      setError(null);
      setLoading(false);
      return session.account;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) throw new Error('Email atau kata sandi tidak sesuai.');
      throw cause instanceof Error ? cause : new Error('Tidak dapat masuk ke server lokal. Coba lagi.');
    } finally {
      loggingIn.current = false;
    }
  }

  function logout(): void {
    if (loggingOut.current) return;
    requestLeave(() => {
      if (loggingOut.current) return;
      loggingOut.current = true;
      void api<{ ok: true }>('/api/logout', { method: 'POST' }).then(
        () => {
          request.current += 1;
          runWithoutGuard(() => {
            startTransition(() => {
              setAccount(null);
              setError(null);
              setLoading(false);
              navigate('/login', { replace: true, state: null });
            });
          });
        },
        (cause: unknown) => {
          setError(cause instanceof Error ? cause.message : 'Tidak dapat keluar dari server lokal. Coba lagi.');
        },
      ).finally(() => { loggingOut.current = false; });
    });
  }
  return <AuthContext.Provider value={{ account, loading, error, login, logout, refresh }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider diperlukan.');
  return context;
}
