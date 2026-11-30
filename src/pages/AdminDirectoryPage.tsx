import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, useAuth } from '../auth';
import { useDirectory, type AccountInput, type DirectoryAccount } from '../directory';
import { ROLE_LABELS, type Role } from '../types';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { useNavigationGuard, useUnsavedChanges } from '../navigation';

type Collection = 'accounts' | 'organizations' | 'yards';
interface Editor { collection: Collection; id?: string }
interface Activation { collection: Collection; id: string; name: string; active: boolean }
const labels: Record<Collection, string> = { accounts: 'akun', organizations: 'organisasi vendor', yards: 'yard' };
const blankAccount: AccountInput = { name: '', email: '', role: 'vendor', organizationId: '', password: '' };

export default function AdminDirectoryPage() {
  const { account } = useAuth();
  const directory = useDirectory();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [activation, setActivation] = useState<Activation | null>(null);
  const [accountInput, setAccountInput] = useState<AccountInput>(blankAccount);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [pending, setPending] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const editorBaseline = useRef('');
  const dirty = Boolean(editor && JSON.stringify(editor.collection === 'accounts' ? accountInput : name) !== editorBaseline.current);
  useUnsavedChanges(Boolean(account?.role === 'admin' && dirty && !pending));
  const { requestLeave } = useNavigationGuard();
  useEffect(() => { document.title = 'Direktori lokal | ARMADA'; }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  if (!account || account.role !== 'admin') return <section className="panel"><div className="panel-body"><h1>Akses direktori dibatasi</h1><p className="page-description">Masuk dengan akun admin aktif untuk mengelola direktori server lokal.</p></div></section>;
  const actorAccountId = account.id;
  const editingOwnAccount = editor?.collection === 'accounts' && editor.id === actorAccountId;
  const activeAdmins = directory.accounts.filter(item => item.role === 'admin' && item.active).length;

  function openEditor(event: MouseEvent<HTMLButtonElement>, collection: Collection, id?: string) {
    opener.current = event.currentTarget;
    setError('');
    setFeedback('');
    if (collection === 'accounts') {
      const old = directory.accounts.find(item => item.id === id);
      const input: AccountInput = old
        ? { name: old.name, email: old.email, role: old.role, organizationId: old.organizationId ?? '', password: '' }
        : { ...blankAccount };
      setAccountInput(input);
      editorBaseline.current = JSON.stringify({ ...input, password: '' });
    } else {
      const value = directory[collection].find(item => item.id === id)?.name ?? '';
      setName(value);
      editorBaseline.current = JSON.stringify(value);
    }
    setEditor({ collection, id });
  }
  function openActivation(event: MouseEvent<HTMLButtonElement>, collection: Collection, record: { id: string; name: string; active: boolean }) {
    opener.current = event.currentTarget;
    setError('');
    setFeedback('');
    setActivation({ collection, id: record.id, name: record.name, active: !record.active });
  }
  function closeDialog() {
    setEditor(null);
    setActivation(null);
    setError('');
    setPending(false);
  }
  async function run(action: () => Promise<void>, success: string) {
    setError('');
    setFeedback('');
    setPending(true);
    try {
      await action();
      setFeedback(success);
      setEditor(null);
      setActivation(null);
      setPending(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Perubahan belum tersimpan. Periksa isian dan coba lagi.');
      setPending(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || pending) return;
    const recordId = editor.id;
    const success = `${labels[editor.collection]} berhasil ${recordId ? 'diperbarui' : 'ditambahkan'}.`;
    if (editor.collection === 'accounts') {
      const password = accountInput.password ?? '';
      if (!recordId && !password) { setError(`Kata sandi wajib diisi minimal ${MIN_PASSWORD_LENGTH} karakter saat membuat akun.`); return; }
      if (password && (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)) {
        setError(`Kata sandi harus ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} karakter.`); return;
      }
      const input: AccountInput = { name: accountInput.name, email: accountInput.email, role: accountInput.role, organizationId: accountInput.organizationId };
      if (password) input.password = password;
      void run(() => recordId ? directory.updateAccount(recordId, input) : directory.addAccount(input), success);
    } else if (editor.collection === 'organizations') {
      void run(() => recordId ? directory.updateOrganization(recordId, name) : directory.addOrganization(name), success);
    } else {
      void run(() => recordId ? directory.updateYard(recordId, name) : directory.addYard(name), success);
    }
  }
  function changeActivation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activation || pending) return;
    const current = activation;
    const success = `${current.name} berhasil ${current.active ? 'diaktifkan kembali' : 'dinonaktifkan'}.`;
    void run(() => {
      if (current.collection === 'accounts') return directory.setAccountActive(current.id, current.active);
      if (current.collection === 'organizations') return directory.setOrganizationActive(current.id, current.active);
      return directory.setYardActive(current.id, current.active);
    }, success);
  }
  function accountProtection(item: DirectoryAccount): string | undefined {
    if (item.id === actorAccountId) return 'Akun yang sedang Anda gunakan tidak dapat dinonaktifkan.';
    if (item.active && item.role === 'admin' && activeAdmins <= 1) return 'Admin aktif terakhir tidak dapat dinonaktifkan.';
    return undefined;
  }

  return <div className="stack directory-page">
    <div className="page-heading"><div><h1>Direktori lokal</h1><p className="page-description">Kelola akun, organisasi vendor, dan yard pada server lokal ARMADA.</p></div></div>
    <aside className="alert alert-warning"><strong>Server lokal dengan kata sandi per akun.</strong><p>Setiap akun memiliki kata sandi sendiri yang disimpan sebagai hash di server lokal. Kata sandi hanya diisi saat membuat akun atau saat admin ingin meresetnya. Direktori ini menentukan siapa yang boleh masuk dan organisasi mana yang dapat diakses vendor.</p></aside>
    {directory.error && <div className="alert alert-error" role="alert">{directory.error} <button type="button" className="underline" onClick={() => void directory.refresh()}>Muat ulang direktori</button></div>}
    {directory.loading && <p role="status">Memuat direktori dari server lokal…</p>}
    {feedback && <div className="alert alert-success" role="status">{feedback}</div>}

    <section className="panel" aria-labelledby="directory-accounts-title">
      <div className="panel-header"><div><h2 id="directory-accounts-title">Akun</h2><p className="muted text-sm">Akun nonaktif tidak dapat masuk. Email dan nama harus unik, termasuk pada akun nonaktif.</p></div><Button className="min-h-[44px]" onClick={event => openEditor(event, 'accounts')}>Tambah akun</Button></div>
      <div className="panel-body"><p className="muted text-sm">Akun sendiri tidak dapat dinonaktifkan atau diubah perannya. Admin aktif terakhir tetap dipertahankan. Mengganti kata sandi, peran, organisasi, atau menonaktifkan akun akan mengakhiri sesi akun tersebut.</p></div>
      {directory.accounts.length ? <div className="table-wrap" role="region" aria-label="Daftar akun lokal" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">Nama / email</th><th scope="col">Peran / organisasi</th><th scope="col">Akses</th><th scope="col">Tindakan</th></tr></thead><tbody>
        {directory.accounts.map(item => {
          const organization = directory.organizations.find(record => record.id === item.organizationId);
          const protection = accountProtection(item);
          return <tr key={item.id}>
            <td data-label="Nama / email" className="whitespace-normal break-words"><strong>{item.name}</strong>{item.id === actorAccountId && <span> (Anda)</span>}<p className="break-all">{item.email}</p></td>
            <td data-label="Peran / organisasi" className="whitespace-normal"><p>{ROLE_LABELS[item.role]}</p>{item.role === 'vendor' && <p>{organization?.name ?? 'Organisasi tidak ditemukan'}</p>}</td>
            <td data-label="Akses"><p>{item.active ? 'Aktif' : 'Nonaktif'}</p>{item.active && item.role === 'vendor' && !organization?.active && <p className="whitespace-normal">Masuk diblokir: organisasi nonaktif</p>}</td>
            <td data-label="Tindakan"><div className="form-actions"><Button className="min-h-[44px]" variant="outline" aria-label={`Edit akun ${item.name}`} onClick={event => openEditor(event, 'accounts', item.id)}>Edit</Button><Button className="min-h-[44px]" variant="outline" disabled={Boolean(protection) || pending} title={protection} aria-label={`${item.active ? 'Nonaktifkan' : 'Aktifkan kembali'} akun ${item.name}`} onClick={event => openActivation(event, 'accounts', item)}>{item.active ? 'Nonaktifkan' : 'Aktifkan kembali'}</Button></div></td>
          </tr>;
        })}
      </tbody></table></div> : <div className="empty-state"><h3>Belum ada akun lokal</h3><p>Tambahkan akun agar pengguna dapat masuk ke peran dan organisasi yang sesuai.</p></div>}
    </section>

    {(['organizations', 'yards'] as const).map(collection => <section className="panel" key={collection} aria-labelledby={`directory-${collection}-title`}>
      <div className="panel-header"><div><h2 id={`directory-${collection}-title`}>{collection === 'organizations' ? 'Organisasi vendor' : 'Yard'}</h2><p className="muted text-sm">{collection === 'organizations' ? 'Organisasi nonaktif memblokir login seluruh akun vendornya. Pengajuan lama tetap tersimpan.' : 'Yard nonaktif tidak tersedia untuk pengajuan baru. Lokasi pada pengajuan lama tetap tersimpan.'}</p></div><Button className="min-h-[44px]" onClick={event => openEditor(event, collection)}>Tambah {labels[collection]}</Button></div>
      {directory[collection].length ? <div className="table-wrap" role="region" aria-label={`Daftar ${labels[collection]} lokal`} tabIndex={0}><table className="data-table"><thead><tr><th scope="col">{collection === 'organizations' ? 'Nama organisasi vendor' : 'Nama yard'}</th><th scope="col">Status</th>{collection === 'organizations' && <th scope="col">Akun tertaut</th>}<th scope="col">Tindakan</th></tr></thead><tbody>
        {directory[collection].map(item => <tr key={item.id}>
          <td data-label="Nama" className="whitespace-normal break-words"><strong>{item.name}</strong></td><td data-label="Status">{item.active ? 'Aktif' : 'Nonaktif'}</td>
          {collection === 'organizations' && <td data-label="Akun tertaut">{directory.accounts.filter(record => record.role === 'vendor' && record.organizationId === item.id).length}</td>}
          <td data-label="Tindakan"><div className="form-actions"><Button className="min-h-[44px]" variant="outline" aria-label={`Edit ${labels[collection]} ${item.name}`} onClick={event => openEditor(event, collection, item.id)}>Edit</Button><Button className="min-h-[44px]" variant="outline" disabled={pending} aria-label={`${item.active ? 'Nonaktifkan' : 'Aktifkan kembali'} ${labels[collection]} ${item.name}`} onClick={event => openActivation(event, collection, item)}>{item.active ? 'Nonaktifkan' : 'Aktifkan kembali'}</Button></div></td>
        </tr>)}
      </tbody></table></div> : <div className="empty-state"><h3>Belum ada {labels[collection]}</h3><p>Gunakan tombol Tambah {labels[collection]} untuk membuat pilihan yang dapat dipakai pada pengajuan.</p></div>}
    </section>)}

    <Dialog open={Boolean(editor || activation)} onOpenChange={open => { if (!open && !pending) requestLeave(closeDialog); }}>
      <DialogContent onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}>
        <DialogHeader><DialogTitle>{editor ? `${editor.id ? 'Edit' : 'Tambah'} ${labels[editor.collection]}` : `${activation?.active ? 'Aktifkan kembali' : 'Nonaktifkan'} ${activation ? labels[activation.collection] : ''}`}</DialogTitle><DialogDescription>{editor ? 'Perubahan disimpan ke server lokal. Nama harus unik; data tidak dihapus permanen.' : 'Perubahan status tidak menghapus pengajuan atau catatan lama.'}</DialogDescription></DialogHeader>
        {error && <div className="alert alert-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
        {editor && <form onSubmit={save} className="stack">
          {editor.collection === 'accounts' ? <>
            <div className="field"><label htmlFor="directory-account-name">Nama akun</label><input id="directory-account-name" required maxLength={120} autoComplete="off" disabled={pending} value={accountInput.name} onChange={event => setAccountInput({ ...accountInput, name: event.target.value })}/></div>
            <div className="field"><label htmlFor="directory-account-email">Email</label><input id="directory-account-email" type="email" required maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending} value={accountInput.email} onChange={event => setAccountInput({ ...accountInput, email: event.target.value })}/></div>
            <div className="field"><label htmlFor="directory-account-role">Peran</label><select id="directory-account-role" disabled={editingOwnAccount || pending} value={accountInput.role} onChange={event => setAccountInput({ ...accountInput, role: event.target.value as Role, organizationId: '' })}>{Object.entries(ROLE_LABELS).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select>{editingOwnAccount && <p>Peran akun sendiri tidak dapat diubah.</p>}</div>
            {accountInput.role === 'vendor' && <div className="field"><label htmlFor="directory-account-organization">Organisasi vendor</label><select id="directory-account-organization" required disabled={pending} value={accountInput.organizationId ?? ''} onChange={event => setAccountInput({ ...accountInput, organizationId: event.target.value })}><option value="">Pilih organisasi vendor</option>{directory.organizations.filter(item => item.active || item.id === accountInput.organizationId).map(item => <option key={item.id} value={item.id}>{item.name}{!item.active ? ' (nonaktif)' : ''}</option>)}</select>{!directory.organizations.some(item => item.active) && <p>Belum ada organisasi aktif. Tambahkan atau aktifkan organisasi terlebih dahulu.</p>}</div>}
            <div className="field"><label htmlFor="directory-account-password">{editor.id ? 'Kata sandi baru (opsional)' : 'Kata sandi'}</label><input id="directory-account-password" type="password" minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} autoComplete="new-password" required={!editor.id} disabled={pending} value={accountInput.password ?? ''} onChange={event => setAccountInput({ ...accountInput, password: event.target.value })}/><p>{MIN_PASSWORD_LENGTH}–{MAX_PASSWORD_LENGTH} karakter. {editor.id ? 'Biarkan kosong agar kata sandi lama tetap berlaku; mengisi kata sandi baru akan mengakhiri sesi akun tersebut.' : 'Sampaikan kata sandi ini kepada pemilik akun melalui jalur aman; aplikasi tidak mengirim email undangan.'}</p></div>
          </> : <div className="field"><label htmlFor="directory-record-name">Nama {labels[editor.collection]}</label><input id="directory-record-name" required maxLength={120} disabled={pending} value={name} onChange={event => setName(event.target.value)}/><p>Nama pada pengajuan lama tidak ikut berubah.</p></div>}
          <DialogFooter><Button type="button" className="min-h-[44px]" variant="outline" disabled={pending} onClick={() => requestLeave(closeDialog)}>Batal</Button><Button className="min-h-[44px]" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : `Simpan ${labels[editor.collection]}`}</Button></DialogFooter>
        </form>}
        {activation && <form className="stack" onSubmit={changeActivation}>
          <p className="break-words">{activation.active ? 'Aktifkan kembali' : 'Nonaktifkan'} <strong>{activation.name}</strong>?</p>
          {activation.collection === 'accounts' && <p className="muted text-sm">{activation.active ? 'Akun dapat masuk kembali dengan kata sandinya jika organisasinya aktif.' : 'Akun tidak dapat masuk dan sesi aktifnya akan berakhir.'}</p>}
          {activation.collection === 'organizations' && <p className="muted text-sm">{activation.active ? 'Akun vendor aktif yang tertaut dapat masuk kembali.' : `Seluruh akun vendor tertaut (${directory.accounts.filter(item => item.role === 'vendor' && item.organizationId === activation.id).length}) tidak dapat masuk. Sesi vendor yang aktif akan berakhir.`}</p>}
          {activation.collection === 'yards' && <p className="muted text-sm">{activation.active ? 'Yard kembali tersedia pada pengajuan baru.' : 'Yard tidak lagi dapat dipilih untuk pengajuan baru.'}</p>}
          <DialogFooter><Button className="min-h-[44px]" type="button" variant="outline" disabled={pending} onClick={closeDialog}>Batal</Button><Button className="min-h-[44px]" type="submit" disabled={pending} variant={activation.active ? 'default' : 'destructive'}>{pending ? 'Menyimpan…' : activation.active ? 'Aktifkan kembali' : 'Nonaktifkan'}</Button></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  </div>;
}
