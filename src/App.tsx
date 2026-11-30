import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Building2, ChevronRight, FileCheck2, HelpCircle, History, LayoutDashboard, LogOut, Menu, Settings2, ShieldCheck, Truck, X } from 'lucide-react';
import { useApp } from './store';
import { ROLE_LABELS } from './types';
import { canAccessPath, roleHome, useAuth } from './auth';
import { PortalLink } from './components/PortalLink';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './components/ui/dialog';
import Notifications from './components/Notifications';
import { useDirectory } from './directory';
import { PageReady, routePage } from './components/RoutePage';
const LoginPage = routePage(() => import('./pages/LoginPage'));
const DashboardPage = routePage(() => import('./pages/DashboardPage'));
const ListPage = routePage(() => import('./pages/ListPage'));
const WizardPage = routePage(() => import('./pages/WizardPage'));
const DetailPage = routePage(() => import('./pages/DetailPage'));
const PermitPage = routePage(() => import('./pages/PermitPage'));
const HistoryPage = routePage(() => import('./pages/HistoryPage'));
const SettingsPage = routePage(() => import('./pages/SettingsPage'));
const QueueTable = lazy(() => import('./components/PermitTable'));
const VendorShell = lazy(() => import('./components/VendorShell'));
const AdminDirectoryPage = routePage(() => import('./pages/AdminDirectoryPage'));
const Toaster = lazy(() => import('sonner').then(module => ({ default: module.Toaster })));

function LoadingPage() {
  return <div className="loading-state" role="status"><span className="loading-spinner"/>Memuat halaman...</div>;
}

export default function App() {
  return <Suspense fallback={<main><LoadingPage/></main>}><Routes>
    <Route path="/" element={<Navigate to="/login" replace/>}/>
    <Route path="/login" element={<LoginPage/>}/>
    <Route element={<RequireSession/>}>
    <Route path="/admin" element={<PortalShell key="admin" admin/>}>
      <Route index element={<DashboardPage/>}/>
      <Route path="pengajuan" element={<ListPage/>}/>
      <Route path="pengajuan/:id" element={<DetailPage/>}/>
      <Route path="permit" element={<ListPage permitMode/>}/>
      <Route path="permit/:id" element={<PermitPage/>}/>
      <Route path="riwayat" element={<HistoryPage/>}/>
      <Route path="pengaturan" element={<SettingsPage/>}/>
      <Route path="direktori" element={<AdminDirectoryPage/>}/>
      <Route path="*" element={<PageReady><NotFound admin/></PageReady>}/>
    </Route>
    <Route path="/portal" element={<OperationalLayout/>}>
      <Route index element={<OperationalHome/>}/>
      <Route path="pengajuan" element={<ListPage/>}/>
      <Route path="pengajuan/baru" element={<WizardPage/>}/>
      <Route path="pengajuan/:id/edit" element={<WizardPage/>}/>
      <Route path="pengajuan/:id" element={<DetailPage/>}/>
      <Route path="review/safety" element={<PageReady><ReviewQueue/></PageReady>}/>
      <Route path="review/safety/:id" element={<DetailPage/>}/>
      <Route path="permit" element={<ListPage permitMode/>}/>
      <Route path="permit/:id" element={<PermitPage/>}/>
      <Route path="riwayat" element={<HistoryPage/>}/>
      <Route path="*" element={<PageReady><NotFound/></PageReady>}/>
    </Route>
    </Route>
    <Route path="*" element={<main className="empty-state"><h1>Halaman tidak ditemukan</h1><p>Kembali ke halaman masuk untuk membuka ruang kerja Anda.</p><Button asChild><Link to="/login">Ke halaman masuk</Link></Button></main>}/>
  </Routes></Suspense>;
}

function RequireSession() {
  const { account, loading } = useAuth();
  const workspace = useApp();
  const directory = useDirectory();
  const location = useLocation();
  if (loading) return <main><LoadingPage/></main>;
  if (!account) return <Navigate to="/login" state={{ from: location.pathname + location.search + location.hash }} replace/>;
  if (!canAccessPath(account.role, location.pathname)) return <Navigate to={roleHome(account.role)} replace/>;
  if (!workspace.ready || !directory.ready) {
    const error = workspace.error || directory.error;
    return <main className="empty-state"><h1>{error ? 'Data server lokal belum dapat dimuat' : 'Memuat ruang kerja...'}</h1>{error ? <><p role="alert">{error}</p><Button onClick={() => { void workspace.refresh(); void directory.refresh(); }}>Coba muat data lagi</Button></> : <p role="status">Memuat pengajuan dan direktori dari komputer ini.</p>}</main>;
  }
  return <Suspense fallback={<LoadingPage/>}><Toaster richColors position="bottom-right" closeButton/><Outlet/></Suspense>;
}

function OperationalLayout() {
  const { role } = useApp();
  const { pathname } = useLocation();
  if (role !== 'vendor') return <PortalShell/>;
  const isHome = pathname === '/portal' || pathname === '/portal/';
  const isSubmission = /^\/portal\/pengajuan(?:\/[^/]+(?:\/edit)?)?\/?$/.test(pathname);
  const isPermitPreview = /^\/portal\/permit\/[^/]+\/?$/.test(pathname);
  if (!isHome && !isSubmission && !isPermitPreview) return <Navigate to="/portal/pengajuan" replace/>;
  return <VendorShell/>;
}

function OperationalHome() {
  const { role } = useApp();
  return role === 'vendor' ? <Navigate to="/portal/pengajuan" replace/> : <DashboardPage/>;
}

function PortalShell({ admin = false }: { admin?: boolean }) {
  const { role, permits, error: permitError } = useApp();
  const { account, logout, error: authError } = useAuth();
  const { error: directoryError } = useDirectory();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const base = admin ? '/admin' : '/portal';
  const portalName = admin ? 'Portal Admin' : 'Portal Operasional';
  const safetyCount = permits.filter(permit => ['submitted', 'safety_review'].includes(permit.status)).length;
  const navigation = [
    { path: '', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/pengajuan', label: 'Daftar Armada Permit', icon: Truck },
    ...(!admin && role === 'safety' ? [{ path: '/review/safety', label: 'Review Safety / Pre-Delivery', icon: ShieldCheck, count: safetyCount }] : []),
    { path: '/permit', label: admin ? 'Pemantauan Permit' : 'Permit Terbit', icon: FileCheck2 },
    { path: '/riwayat', label: 'Riwayat & Audit Trail', icon: History },
    ...(admin ? [{ path: '/pengaturan', label: 'Pengaturan Surat', icon: Settings2 }, { path: '/direktori', label: 'Akun & master data', icon: Building2 }] : []),
  ];
  const activeTitle = [...navigation].reverse().find(item => item.path && location.pathname.startsWith(base + item.path))?.label || 'Dashboard';
  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo(0, 0);
    document.title = `${activeTitle} | ${portalName} ARMADA`;
  }, [location.pathname, activeTitle, portalName]);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const sidebar = document.querySelector<HTMLElement>('.sidebar');
    const controls = () => Array.from(sidebar?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') || []).filter(element => element.offsetParent !== null);
    controls()[0]?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
      if (event.key !== 'Tab') return;
      const elements = controls();
      const first = elements[0]; const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); document.body.style.overflow = overflow; previous?.focus({ preventScroll: true }); };
  }, [mobileOpen]);

  return <><a className="skip-link" href="#main">Lewati ke konten</a><div className={`app-shell ${admin ? 'admin-portal' : 'operational-portal'}`}>
    {mobileOpen && <button className="mobile-overlay no-print" aria-label="Tutup menu navigasi" onClick={() => setMobileOpen(false)}/>}
    <aside className={`sidebar no-print ${mobileOpen ? 'is-open' : ''}`}>
      <Link className="brand" to={base}><span className="brand-title">ARMADA<span className="brand-point">.</span></span><span className="brand-subtitle">PERMIT MANAGEMENT SYSTEM</span></Link>
      <button className="sidebar-close" aria-label="Tutup menu" onClick={() => setMobileOpen(false)}><X size={20}/></button>
      <div className="workspace-label">{admin ? <Settings2 size={19}/> : <Building2 size={19}/>}<div>{portalName}<small>{admin ? 'Pemantauan & konfigurasi sistem' : 'Pengajuan, pemeriksaan & penerbitan'}</small></div></div>
      <p className="nav-label">{admin ? 'ADMINISTRASI' : 'RUANG KERJA'}</p>
      <nav aria-label={`Navigasi ${portalName}`}>{navigation.map(item => <NavLink key={item.path} to={base + item.path} end={!item.path || item.path === '/pengajuan'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}><item.icon size={19}/><span>{item.label}</span>{'count' in item && typeof item.count === 'number' && item.count > 0 && <small>{item.count}</small>}</NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="demo-info"><span className="demo-label">{admin ? 'ADMIN LOKAL' : 'OPERASIONAL LOKAL'}</span><p>Akses mengikuti akun yang masuk. Data tersimpan di database pada komputer ini.</p></div><button className="help-button" onClick={() => { setMobileOpen(false); setHelpOpen(true); }}><HelpCircle size={18}/>Panduan portal<ChevronRight size={16}/></button><button className="help-button" onClick={() => void logout()}><LogOut size={18}/>Keluar akun</button><p className="sidebar-version">ARMADA PMS <span>v1.0</span></p></div>
    </aside>
    <div className="main-shell"><header className="topbar no-print"><div className="breadcrumb"><button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Buka menu" aria-expanded={mobileOpen}><Menu size={20}/><span>Menu</span></button><span className="breadcrumb-root">{portalName}</span><ChevronRight size={14} aria-hidden="true"/><strong>{activeTitle}</strong></div><div className="topbar-actions">{account && <Notifications permits={permits} role={role} accountId={account.id}/>}<span className="topbar-divider" aria-hidden="true"/><div className="admin-identity" title={ROLE_LABELS[role]}><span className="user-initial" title={account?.name} aria-hidden="true">{account?.name.split(' ').map(word => word[0]).join('')}</span><span className="admin-identity-copy"><strong>{account?.name}</strong><span>{ROLE_LABELS[role]}</span></span></div><button type="button" className="topbar-logout" onClick={() => void logout()} aria-label="Keluar" title="Keluar"><LogOut size={18} aria-hidden="true"/></button></div></header>
      <main id="main" tabIndex={-1}>{authError && <p role="alert" className="alert alert-error no-print">{authError}</p>}{directoryError && <p role="alert" className="alert alert-error no-print">{directoryError}</p>}{permitError && <p role="alert" className="alert alert-error no-print">{permitError}</p>}<Suspense fallback={<LoadingPage/>}><Outlet/></Suspense></main>
      <footer className="app-footer no-print"><span>ARMADA · {portalName}</span><span>Server lokal · Database SQLite</span></footer>
    </div>
  </div><Dialog open={helpOpen} onOpenChange={setHelpOpen}><DialogContent><DialogHeader><DialogTitle>Panduan {portalName}</DialogTitle><DialogDescription>Kedua portal membaca database server lokal yang sama. Server memeriksa sesi, peran, dan organisasi pada setiap tindakan.</DialogDescription></DialogHeader>{admin ? <div className="stack"><p>Pantau pengajuan, baca lampiran legal pada checklist dan hasil pemeriksaan, serta telusuri riwayat. Gunakan Pengaturan Surat untuk mengubah pola nomor dan daftar kode.</p><p>Admin tidak membuat pengajuan, memberikan keputusan pemeriksaan, menerbitkan, atau mencetak permit. Tindakan tersebut tersedia di Portal Operasional sesuai role.</p></div> : <ol className="help-steps"><li><strong>Pembuat / PIC Vendor</strong><p>Ikuti tiga langkah: Informasi Armada, Checklist Kelayakan, lalu Review &amp; Submit. Lampirkan STNK, KIR, SIM Driver, KTP sopir, dan KTP kernet yang berada di truk. Jika tidak ada kernet, pilih N/A dengan alasan. Foto diambil langsung melalui kamera; hanya STNK, KIR, dan SIM Driver boleh dari galeri. Foto item kendaraan tetap opsional. Draft belum dapat direview. Ajukan dengan tanda tangan vendor untuk masuk antrean pemeriksaan.</p></li><li><strong>Safety / Pre-Delivery Officer</strong><p>Akun Safety dan Pre-Delivery memiliki akses yang sama ke satu antrean dan satu checklist bersama. Salah satu petugas dapat memberi revisi atau penolakan, atau memilih kode surat dan menandatangani satu persetujuan akhir untuk sekaligus menerbitkan permit. Tidak ada persetujuan berurutan. Permit terbit dapat dicetak oleh kedua akun.</p></li></ol>}<p className="alert alert-warning">Jaga akses komputer dan folder data. Sistem belum dihosting; QR dan tautan localhost hanya dapat dibuka pada komputer yang menjalankan server. Persetujuan nama bukan tanda tangan elektronik tersertifikasi.</p></DialogContent></Dialog></>;
}

function NotFound({ admin = false }: { admin?: boolean }) {
  const { role } = useApp();
  return <section className="empty-state panel"><h1>Halaman tidak tersedia</h1><p>{admin ? 'Portal Admin hanya menyediakan pemantauan dan pengaturan surat.' : 'Alamat ini tidak tersedia di Portal Operasional.'}</p><Button asChild><PortalLink to={role === 'vendor' ? '/pengajuan' : '/'}>Kembali ke ruang kerja</PortalLink></Button></section>;
}

function ReviewQueue() {
  const { permits } = useApp();
  const queue = permits.filter(permit => ['submitted', 'safety_review'].includes(permit.status));
  return <div className="stack"><div className="page-heading"><div><p className="page-kicker">ANTREAN PEMERIKSAAN</p><h1>Review Safety / Pre-Delivery</h1><p className="page-description">{queue.length} pengajuan menunggu pemeriksaan satu checklist bersama dan satu keputusan dari akun Safety atau Pre-Delivery.</p></div></div><QueueTable permits={queue}/></div>;
}
