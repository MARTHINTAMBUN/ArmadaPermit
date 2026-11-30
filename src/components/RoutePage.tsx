import { Component, Suspense, createElement, lazy, useEffect, useState, type Attributes, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useApp } from '../store';
import { useNavigationGuard } from '../navigation';
import { Button } from './ui/button';

class PageErrorBoundary extends Component<{ children: ReactNode; onRetry: () => void; onReload: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel empty-state" role="alert">
      <h1 tabIndex={-1} ref={heading => heading?.focus()}>Halaman gagal dimuat</h1>
      <p>Halaman atau asetnya tidak dapat dimuat. Data yang sudah disimpan tetap tersedia. Coba lagi tanpa keluar dari ruang kerja.</p>
      <div className="toolbar flex-wrap">
        <Button onClick={this.props.onRetry}>Coba muat halaman lagi</Button>
        <Button variant="outline" onClick={this.props.onReload}>Muat ulang aplikasi</Button>
      </div>
      <p className="muted text-sm">Muat ulang aplikasi dapat membuang input yang belum disimpan.</p>
    </section>;
  }
}

export function PageReady({ children }: { children: ReactNode }) {
  const { pathname, hash, key } = useLocation();
  const { permits } = useApp();
  const id = pathname.match(/\/(?:pengajuan|permit|review\/safety)\/([^/]+)/)?.[1];
  const permit = permits.find(item => item.id === id);
  const reference = permit?.number ?? '';
  const anchorNavigationKey = hash ? key : null;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('main h1, .login-page h1');
      if (!heading) return;
      const context = pathname.startsWith('/admin') ? 'Portal Admin ARMADA' : pathname.startsWith('/portal') ? 'Portal Operasional ARMADA' : 'ARMADA Permit Management';
      const title = heading.textContent?.trim() ?? '';
      document.title = `${title}${reference && !title.includes(reference) ? ` · ${reference}` : ''} | ${context}`;
      heading.tabIndex = -1;
      const target = hash ? document.getElementById(hash.slice(1)) : null;
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      } else {
        heading.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, reference, hash, anchorNavigationKey]);
  return children;
}

export function routePage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return function RoutePage(props: P) {
    const { pathname } = useLocation();
    const { requestLeave } = useNavigationGuard();
    const [attempt, setAttempt] = useState(0);
    const [Page, setPage] = useState(() => lazy(load));
    return <PageErrorBoundary key={`${pathname}:${attempt}`} onRetry={() => { setPage(() => lazy(load)); setAttempt(value => value + 1); }} onReload={() => requestLeave(() => window.location.reload())}>
      <Suspense fallback={<div className="loading-state" role="status">Memuat isi halaman ARMADA...</div>}>
        <PageReady>{createElement(Page, props as Attributes & ComponentProps<typeof Page>)}</PageReady>
      </Suspense>
    </PageErrorBoundary>;
  };
}
