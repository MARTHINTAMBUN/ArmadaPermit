import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../auth';
import { useApp } from '../store';
import { PortalLink } from './PortalLink';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import './vendor-shell.css';
import Notifications from './Notifications';
import { useDirectory } from '../directory';


export default function VendorShell() {
  const { error: permitError, permits, role } = useApp();
  const { error: directoryError } = useDirectory();
  const { account, logout, error: authError } = useAuth();
  const { pathname } = useLocation();
  const creating = pathname.endsWith('/pengajuan/baru');
  const helpTitle = useRef<HTMLHeadingElement>(null);
  const title = creating ? 'Buat pengajuan'
    : pathname.endsWith('/edit') ? 'Edit draft atau revisi'
    : pathname.startsWith('/portal/permit/') ? 'Lihat permit'
    : /^\/portal\/pengajuan\/[^/]+$/.test(pathname) ? 'Detail pengajuan'
    : 'Pengajuan armada';

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${title} | Ruang Vendor ARMADA`;
  }, [pathname, title]);


  return <Dialog>
    <div className="vendor-portal vendor-workspace">
      <a className="vendor-skip-link no-print" href="#main">Lewati ke konten</a>
      <header className="vendor-header no-print">
        <div className="vendor-header-inner">
          <PortalLink className="vendor-brand" to="/pengajuan" aria-label="ARMADA, pengajuan vendor">
            <span className="vendor-brand-name">ARMADA<span>PERMIT</span></span>
            <span className="vendor-workspace-label">Ruang Vendor</span>
          </PortalLink>
          <nav className="vendor-nav" aria-label="Navigasi Ruang Vendor">
            <PortalLink className="vendor-nav-link" to="/pengajuan" aria-current={!creating ? 'page' : undefined}>Pengajuan</PortalLink>
            <DialogTrigger asChild><Button className="vendor-nav-link" type="button" variant="ghost">Panduan</Button></DialogTrigger>
            {account && <Notifications permits={permits} role={role} accountId={account.id}/>}
          </nav>
          <div className="vendor-role-switcher">
            <span className="vendor-account-avatar" aria-hidden="true">{account?.name.split(' ').map(word => word[0]).join('').slice(0, 2)}</span>
            <div className="vendor-account-copy"><span>Portal Operasional · {account?.name}</span><strong>{account?.email}</strong></div>
            <button type="button" className="vendor-logout" onClick={() => void logout()} aria-label="Keluar dari akun Vendor" title="Keluar dari akun Vendor"><LogOut size={20} aria-hidden="true"/></button>
          </div>
        </div>
      </header>
      <main className="vendor-main" id="main" tabIndex={-1}>
        {authError && <p className="alert alert-error vendor-storage-error no-print" role="alert">{authError}</p>}
        {permitError && <p className="alert alert-error vendor-storage-error no-print" role="alert">{permitError}</p>}
        {directoryError && <p className="alert alert-error vendor-storage-error no-print" role="alert">{directoryError}</p>}
        <Suspense fallback={<section className="vendor-loading" role="status" aria-live="polite"><h1>Memuat halaman pengajuan...</h1><p>Formulir dan data pengajuan sedang disiapkan.</p></section>}>
          <Outlet/>
        </Suspense>
      </main>
      <footer className="vendor-footer no-print">
        <div><span>ARMADA · Ruang Vendor</span><span>Server lokal. Akses pengajuan dibatasi berdasarkan organisasi akun.</span></div>
      </footer>
      <DialogContent className="vendor-portal vendor-help-dialog" onOpenAutoFocus={event => { event.preventDefault(); helpTitle.current?.focus(); }}>
        <DialogHeader>
          <DialogTitle ref={helpTitle} tabIndex={-1}>Panduan pengajuan vendor</DialogTitle>
          <DialogDescription>Mulai pengajuan, simpan pekerjaan, dan tanggapi catatan revisi dari daftar Pengajuan.</DialogDescription>
        </DialogHeader>
        <div className="vendor-help-content">
          <section>
            <h3>Membuat dan mengirim pengajuan</h3>
            <p>Pilih Buat pengajuan dan ikuti tiga langkah: Informasi Armada, Checklist Kelayakan, lalu Review &amp; Submit. Lampirkan STNK, KIR, SIM Driver, dan KTP sopir pada checklist. KTP kernet wajib bila ada kernet di truk; jika tidak ada, pilih N/A dan jelaskan alasannya. Periksa ringkasan sebelum memilih Ajukan pemeriksaan dan mengonfirmasi pengiriman. Draft belum masuk antrean pemeriksaan. Salah satu akun Safety atau Pre-Delivery memeriksa satu checklist bersama dan memberi keputusan akhir, tanpa persetujuan berurutan.</p>
          </section>
          <section>
            <h3>Tanda tangan QR dari nama</h3>
            <p>Pada Review &amp; Submit, ketik nama lalu tekan Enter untuk membuat pratinjau QR. Enter tidak mengirim pengajuan. Centang persetujuan, lalu ajukan dan konfirmasi. Pengiriman yang berhasil mencatat nama dan waktu di server; Simpan draft tidak menyimpan tanda tangan. Mengubah nama membatalkan persetujuan, jadi tekan Enter dan centang kembali sebelum mengajukan. QR pada permit terbit membuka status penerbitan di server lokal. Persetujuan nama bukan tanda tangan elektronik tersertifikasi.</p>
          </section>
          <section>
            <h3>Menyimpan draft dan memperbaiki revisi</h3>
            <p>Pilih Simpan draft sebelum meninggalkan formulir. Di daftar Pengajuan, gunakan Lanjutkan draft untuk meneruskan pekerjaan atau Perbaiki pengajuan untuk membaca dan menanggapi catatan reviewer. Setelah perbaikan, pilih Ajukan ulang. Pengajuan yang sudah dikirim hanya dapat dibaca sampai ada permintaan revisi.</p>
          </section>
          <section>
            <h3>Arti prioritas checklist</h3>
            <ul>
              <li><strong>Hijau:</strong> wajib diperiksa dan hasilnya OK.</li>
              <li><strong>Kuning:</strong> pilih kondisi; NOT OK atau N/A memerlukan alasan dan persetujuan reviewer untuk pengecualian.</li>
              <li><strong>Biru:</strong> opsional sebagai referensi, tidak memblokir pengajuan.</li>
            </ul>
            <p>Warna menunjukkan prioritas, bukan hasil pemeriksaan.</p>
          </section>
          <section>
            <h3>Foto langsung dan dokumen dari galeri</h3>
            <p>Ambil foto bukti melalui kamera di aplikasi. Hanya STNK, Uji Berkala (KIR), dan SIM Driver yang boleh dipilih dari galeri atau berkas JPEG, PNG, WEBP, maksimal 2 MB. KTP sopir dan kernet difoto langsung. Kamera memerlukan izin browser dan localhost; jika akses ditolak, izinkan kamera lalu coba lagi. Foto dokumen diperkecil hingga 100 KB, foto item lainnya hingga 40 KB, lalu diunggah ke server lokal. Periksa keterbacaan lewat pratinjau, lalu pilih Simpan draft untuk menautkan foto ke pengajuan.</p>
          </section>
          <section>
            <h3>Penyimpanan dan permit</h3>
            <p>Daftar menampilkan pengajuan organisasi akun yang masuk. Data tersimpan di database pada komputer yang menjalankan server, bukan di browser. Saat permit terbit, buka Lihat permit dari pengajuan terkait. Notifikasi mengikuti perubahan data; status baca disimpan per akun di server. Email dan push browser tidak dikirim.</p>
          </section>
        </div>
        <DialogFooter><DialogClose asChild><Button type="button">Tutup panduan</Button></DialogClose></DialogFooter>
      </DialogContent>
    </div>
  </Dialog>;
}
