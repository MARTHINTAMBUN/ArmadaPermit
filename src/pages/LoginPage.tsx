import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { canAccessPath, roleHome, useAuth } from '../auth';
import './login.css';

export default function LoginPage() {
  const { account, loading, error: sessionError, login } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  useEffect(() => { document.title = 'Masuk | ARMADA Permit Management'; }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  const returnPath: unknown = location.state?.from;
  if (account) return <Navigate to={typeof returnPath === 'string' && canAccessPath(account.role, returnPath) ? returnPath : roleHome(account.role)} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await login(email, password);
    } catch (cause) {
      if (!mounted.current) return;
      setError({ message: cause instanceof Error ? cause.message : 'Tidak dapat masuk. Periksa email dan kata sandi, lalu coba lagi.' });
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  return <div className="login-page">
    <header className="login-header">
      <div className="login-wordmark">
        <span className="login-brand-name">ARMADA</span>
        <span className="login-brand-description">Permit Management System</span>
      </div>
      <span className="login-demo-label">Server lokal</span>
    </header>

    <aside className="login-information" aria-labelledby="login-workspace-title">
      <div>
        <h2 id="login-workspace-title">Satu ruang kerja untuk operasional armada.</h2>
        <p>Pengajuan, pemeriksaan kelayakan, dan penerbitan permit menggunakan data yang sama pada server lokal ini.</p>
        <dl className="login-role-list">
          <div><dt>Vendor</dt><dd>Lengkapi pengajuan dan perbaiki revisi.</dd></div>
          <div><dt>Safety / Pre-Delivery Officer</dt><dd>Kedua akun berbagi satu antrean dan satu checklist. Salah satu petugas memberi satu keputusan, menerbitkan, lalu mencetak permit.</dd></div>
          <div><dt>Admin</dt><dd>memiliki portal terpisah untuk pemantauan, direktori, dan pengaturan.</dd></div>
        </dl>
      </div>
      <p className="login-information-footer">Masuk dengan email dan kata sandi akun yang dibuat admin.</p>
    </aside>

    <main id="main" className="login-main" aria-labelledby="login-title">
      <div className="login-content">
        <div className="login-card">
        <div className="login-heading">
          <h1 id="login-title">Masuk ke ARMADA</h1>
          <p>Gunakan akun Anda. Ruang kerja akan terbuka sesuai peran akun.</p>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          {sessionError && !error && <div className="login-error" role="alert"><p>{sessionError}</p></div>}
          {error && <div className="login-error" id="login-error" role="alert" tabIndex={-1} ref={errorRef}>
            <strong>Tidak dapat masuk</strong>
            <p>{error.message}</p>
          </div>}
          {loading && <p role="status">Memeriksa sesi pada server lokal…</p>}

          <div className="login-field">
            <label htmlFor="login-email">Email</label>
            <input id="login-email" ref={emailRef} type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={pending || loading} value={email} onChange={event => setEmail(event.target.value)} />
          </div>

          <div className="login-field">
            <label htmlFor="login-password">Kata sandi</label>
            <div className="login-password-control">
              <input id="login-password" type={passwordVisible ? 'text' : 'password'} name="password" autoComplete="current-password" required disabled={pending || loading} value={password} onChange={event => setPassword(event.target.value)} />
              <button className="login-password-toggle" type="button" aria-controls="login-password" aria-label={passwordVisible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setPasswordVisible(visible => !visible)}>{passwordVisible ? 'Sembunyikan' : 'Tampilkan'}</button>
            </div>
          </div>

          <button className="login-submit" type="submit" disabled={pending || loading}>{pending ? 'Memeriksa akun…' : 'Masuk'}</button>
        </form>
        </div>

        <aside className="login-demo-note" id="login-demo-note" aria-labelledby="login-demo-note-title">
          <h2 id="login-demo-note-title">Tentang penerapan lokal</h2>
          <p>Aplikasi ini berjalan sepenuhnya di komputer Anda melalui server lokal dan database SQLite. Autentikasi diperiksa server melalui cookie sesi; kata sandi tidak disimpan di browser. Setiap akun memiliki kata sandi sendiri yang dibuat admin.</p>
          <p>Akun admin pertama dibuat oleh operator server dengan perintah <code>npm run bootstrap</code> menggunakan <code>ARMADA_ADMIN_EMAIL</code>, <code>ARMADA_ADMIN_NAME</code>, dan <code>ARMADA_ADMIN_PASSWORD</code>. Setelah masuk, admin dapat membuat akun vendor dan safety dari Direktori.</p>
        </aside>
      </div>
    </main>
  </div>;
}
