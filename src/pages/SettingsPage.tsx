import NumberSettings from '../components/NumberSettings';
import { PortalLink as Link } from '../components/PortalLink';
import { Button } from '../components/ui/button';
import { useApp } from '../store';

export default function SettingsPage() {
  const { role, config } = useApp();
  return <div className="stack">
    <header className="page-heading">
      <div><p className="page-kicker">Administrasi</p><h1>Pengaturan dan data lokal</h1><p className="page-description">Kelola pola nomor surat dan penyimpanan database pada komputer ini.</p></div>
      <Button asChild variant="outline"><Link to="/permit">Lihat daftar permit</Link></Button>
    </header>
    {role !== 'admin' && <div className="alert alert-warning" role="status">Akses pengaturan dibatasi untuk Admin. Peran aktif Anda hanya dapat membaca konfigurasi tersimpan; perubahan dilakukan melalui Portal Admin.</div>}
    <NumberSettings key={`${role}:${config.pattern}:${JSON.stringify(config.codes)}`} />
    <section className="panel"><div className="panel-body stack">
      <h2>Backup database dan foto</h2>
      <p>Konfigurasi, akun, dan pengajuan tersimpan di database server lokal, bukan di penyimpanan browser. Perubahan pola nomor tidak mengubah nomor dokumen yang telah diterbitkan.</p>
      <p>Dari terminal pada folder proyek, jalankan <code>npm run backup -- ./backups/armada-cadangan</code>. Gunakan folder tujuan baru setiap kali membuat backup.</p>
      <p>Untuk memulihkan, hentikan server terlebih dahulu, lalu jalankan <code>npm run restore -- ./backups/armada-cadangan</code>. Direktori data yang sudah berisi memerlukan opsi <code>--replace</code>; buat backup sebelum menggantinya.</p>
      <p className="muted">Backup mencakup database dan foto, tanpa sesi login aktif. Berkas tidak dienkripsi; simpan di lokasi pribadi. Petunjuk lengkap tersedia di README.</p>
    </div></section>
  </div>;
}
