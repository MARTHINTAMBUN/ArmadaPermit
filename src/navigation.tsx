import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';

interface NavigationGuard {
  register: (owner: symbol, dirty: boolean) => () => void;
  requestLeave: (action: () => void) => void;
  runWithoutGuard: (action: () => void) => void;
}
const Context = createContext<NavigationGuard | null>(null);

export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const owners = useRef(new Map<symbol, boolean>());
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const isDirty = useCallback(() => [...owners.current.values()].some(Boolean), []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isDirty() &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search || currentLocation.hash !== nextLocation.hash));
  const register = useCallback((owner: symbol, dirty: boolean) => {
    owners.current.set(owner, dirty);
    return () => { owners.current.delete(owner); };
  }, []);
  const runWithoutGuard = useCallback((action: () => void) => {
    const previous = new Map(owners.current);
    owners.current.clear();
    try { action(); }
    finally {
      // Restore protection if navigation did not unmount the editor (for example, a failed action).
      for (const [owner, dirty] of previous) owners.current.set(owner, dirty);
    }
  }, []);
  const requestLeave = useCallback((action: () => void) => {
    if (isDirty()) setPendingAction(() => action);
    else action();
  }, [isDirty]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [isDirty]);

  const open = pendingAction !== null || blocker.state === 'blocked';
  function cancel() {
    setPendingAction(null);
    if (blocker.state === 'blocked') blocker.reset();
  }
  function leave() {
    if (pendingAction) {
      const action = pendingAction;
      setPendingAction(null);
      if (blocker.state === 'blocked') blocker.reset();
      runWithoutGuard(action);
    } else if (blocker.state === 'blocked') blocker.proceed();
  }
  return <Context.Provider value={{ register, requestLeave, runWithoutGuard }}>
    {children}
    <Dialog open={open} onOpenChange={next => { if (!next) cancel(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Tinggalkan perubahan yang belum disimpan?</DialogTitle><DialogDescription>Perubahan pada halaman ini akan hilang. Pilih Tetap mengisi untuk menyimpan pekerjaan terlebih dahulu.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={cancel}>Tetap mengisi</Button><Button variant="destructive" onClick={leave}>Tinggalkan halaman</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </Context.Provider>;
}

export function useNavigationGuard() {
  const context = useContext(Context);
  if (!context) throw new Error('NavigationGuardProvider diperlukan.');
  return context;
}

export function useUnsavedChanges(dirty: boolean) {
  const { register, runWithoutGuard } = useNavigationGuard();
  const owner = useRef(Symbol('editor'));
  useLayoutEffect(() => register(owner.current, dirty), [dirty, register]);
  return { runWithoutGuard };
}
