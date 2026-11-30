# ARMADA Permit Management System

Aplikasi pengajuan kelayakan armada dengan frontend React/TypeScript dan backend Fastify + SQLite. Berjalan di komputer lokal; tidak memerlukan hosting, database cloud, atau akun layanan eksternal. Database, foto, sesi, dan status baca notifikasi dikelola server, bukan `localStorage`.

## Menjalankan di Windows

### 1. Siapkan Node.js 24

Gunakan Node.js **24 atau lebih baru** dan npm. Periksa dari terminal baru:

```powershell
node --version
npm --version
npm ci --include=optional
```

Node 18 tidak mendukung runtime dan opsi yang dipakai proyek ini. SQLite memakai modul bawaan `node:sqlite`; pengolahan foto memakai Sharp. Jika Sharp tidak dapat dimuat, pastikan Node 24 sudah aktif lalu jalankan `npm install --include=optional` untuk memasang binary sesuai platform.

### 2. Buat konfigurasi dan admin pertama

```powershell
Copy-Item .env.example .env
```

Isi `ARMADA_ADMIN_EMAIL`, `ARMADA_ADMIN_NAME`, dan `ARMADA_ADMIN_PASSWORD` di `.env`. Tentukan kata sandi pribadi 12–128 karakter; tidak ada kata sandi demo bersama. Pertahankan konfigurasi lokal berikut untuk pengembangan:

```dotenv
ARMADA_ORIGIN=http://127.0.0.1:5173
ARMADA_DATA_DIR=./data
HOST=127.0.0.1
PORT=3001
```

Kemudian, **sebelum server dijalankan**:

```powershell
npm run bootstrap
```

Bootstrap hanya membuat admin pertama dan menolak menimpa admin yang sudah ada. Tidak membuat organisasi, yard, akun Vendor/Safety, atau pengajuan fiktif. Setelah bootstrap berhasil, hapus nilai `ARMADA_ADMIN_PASSWORD` dari `.env`; login berikutnya menggunakan hash yang sudah tersimpan di database. Jangan commit atau membagikan `.env`.

### 3. Jalankan aplikasi

```powershell
npm run dev
```

Buka **http://127.0.0.1:5173**. Perintah ini menjalankan API pada port 3001 dan Vite pada port 5173; Vite meneruskan `/api` ke backend. Gunakan alamat persis tersebut, bukan `localhost` atau port lain, karena origin permintaan tulis harus cocok dengan `ARMADA_ORIGIN`.

Masuk dengan admin yang dibuat tadi. Pada **Akun & master data**:

1. Tambahkan organisasi Vendor dan yard.
2. Buat akun Vendor, pilih organisasinya, dan tetapkan kata sandi.
3. Buat akun Safety atau Pre-Delivery dengan role **Safety / Pre-Delivery Officer** dan kata sandi masing-masing.
4. Keluar, lalu masuk sebagai akun yang akan digunakan.

Data awal kosong adalah kondisi normal. Tutup proses dengan Ctrl+C. Pada Windows, jawab `Y` bila terminal menanyakan penghentian batch. Launcher meminta backend menutup database dan melepas lock melalui IPC sebelum keluar. Jalankan kembali perintah yang sama untuk melanjutkan; data yang sudah tersimpan tetap ada.

### Build lokal tanpa Vite

```powershell
npm run build
```

Ubah `ARMADA_ORIGIN` di `.env` menjadi `http://127.0.0.1:3001`, kemudian:

```powershell
npm start
```

Buka **http://127.0.0.1:3001**. Backend menyajikan hasil build `dist/` dan API pada origin yang sama. `npm run preview` memakai jalur server yang sama. Hentikan server sebelum mengganti konfigurasi atau beralih kembali ke origin pengembangan.

Default `HOST=127.0.0.1` membatasi akses ke komputer ini. Konfigurasi Docker/Caddy yang sudah ada tidak diperlukan untuk penggunaan lokal. Mengunggah `dist/` ke hosting statis saja **tidak** menjalankan database atau API.

## Akun dan kewenangan

| Peran | Halaman awal | Kewenangan |
|---|---|---|
| Admin | `/admin` | Monitoring semua organisasi, konfigurasi nomor, pengelolaan akun/organisasi/yard |
| Vendor | `/portal/pengajuan` | Membuat dan memperbaiki pengajuan organisasinya, mengajukan pemeriksaan, membuat draft perpanjangan |
| Safety / Pre-Delivery | `/portal/review/safety` | Review bersama, revisi/penolakan, penerbitan dan cetak permit, pencabutan, konfirmasi masuk serta keputusan UT |

Safety dan Pre-Delivery adalah akun dengan role yang sama, bukan dua tahap persetujuan. Admin tidak memberi keputusan operasional. Server menentukan identitas aktor dari sesi, bukan dari ID/nama aktor yang dikirim browser.

- Password di-hash menggunakan scrypt dengan salt acak per password.
- Cookie sesi `HttpOnly`, `SameSite=Strict`, berlaku 12 jam. Cookie memakai `Secure` bila origin HTTPS dikonfigurasi.
- Token sesi disimpan sebagai hash di database. Login, logout, dan pemeriksaan sesi memakai server.
- Reset password, perubahan role/organisasi, atau penonaktifan akun mencabut sesi terkait. Penonaktifan organisasi mencabut sesi akun Vendor yang tertaut; pengaktifan kembali tidak menghidupkan sesi lama.
- Admin tidak dapat menonaktifkan atau mengganti role/organisasi akun sendiri. Admin aktif terakhir dilindungi.
- Nama dan email dicadangkan termasuk pada data nonaktif. Penonaktifan tidak menghapus pengajuan historis.
- Vendor tidak menerima daftar akun/organisasi lain atau pengajuan organisasi lain melalui API.

## Alur pengajuan

1. Vendor mengisi **Informasi Armada → Checklist Kelayakan → Review & Submit**. Draft boleh belum lengkap.
2. Saat mengirim, informasi, checklist wajib, bukti foto, dan persetujuan nama Vendor harus lengkap. Server memvalidasi ulang semuanya.
3. Safety/Pre-Delivery memulai review, melakukan cross-check, lalu meminta revisi, menolak, atau mengonfirmasi persetujuan dan memilih kode surat untuk menerbitkan permit.
4. Penerbitan menyimpan status, nomor, waktu, identitas pemeriksa, persetujuan, dan audit dalam satu transaksi. Nomor terbit memiliki constraint unik di database. Perkiraan nomor di frontend bukan nomor final yang sudah dipesan.
5. Permit terbit adalah **izin masuk UT**, bukan izin memuat otomatis. Petugas mengonfirmasi kedatangan aktual, kemudian mencatat keputusan diizinkan memuat/mengangkut unit atau dikembalikan.
6. Pencabutan memerlukan alasan 10–1000 karakter. Pengembalian tidak mencabut permit secara otomatis. Perpanjangan membuat draft baru; checklist/foto/persetujuan harus dilengkapi lagi.

Revisi mengembalikan pengajuan ke Vendor dan menghapus persetujuan aktif pada siklus tersebut, tetapi audit tetap dipertahankan. Pengajuan ditolak atau terbit tidak dapat diedit sebagai draft.

Semua perubahan pengajuan yang sudah ada menyertakan `expectedUpdatedAt`. Server menguji versi di dalam transaksi dan mengembalikan **409** jika data berubah. Input editor tidak otomatis ditimpa oleh polling. Salin pekerjaan yang belum disimpan, kemudian muat ulang data bila terjadi konflik.

Pengajuan dan direktori diperbarui melalui polling sekitar 10 detik serta saat jendela kembali aktif. Ini bukan WebSocket atau jaminan pembaruan seketika. Notifikasi diturunkan dari data pengajuan, sedangkan status baca disimpan per akun di server; menandai dibaca tidak menyelesaikan tugas. Tidak ada email atau push browser.

## Checklist, foto, dan QR

Definisi 31 item berada di `src/data/checklist.ts`. Hijau wajib OK; kuning memerlukan kondisi serta alasan/pengecualian bila bukan OK; biru opsional. Dokumen wajib berada pada item 27–31. KTP kernet dapat N/A dengan alasan bila kernet tidak ada, sesuai validasi pemeriksaan yang sudah tersedia.

Frontend tetap membedakan pengambilan kamera dan pemilihan berkas: STNK/KIR/SIM boleh dipilih dari berkas; item lain menggunakan kamera. Kamera memerlukan izin browser dan origin localhost yang dipercaya. Pembatasan sumber kamera merupakan perilaku antarmuka, bukan bukti server bahwa gambar benar-benar diambil saat itu.

Foto diperkecil di browser, lalu diunggah. Server membatasi input hingga 12 MiB, memeriksa decode/format/dimensi, menolak gambar rusak atau animasi multi-halaman, menormalisasi ke JPEG tanpa metadata, dan membatasi hasil hingga 100 KiB. Setiap foto memiliki ID acak, pemilik, dan tautan pengajuan; data URL inline atau lampiran demo tidak diterima sebagai bukti server.

Unduhan foto memerlukan sesi dan pemeriksaan akses. File tidak disajikan dari direktori statis. Foto yang belum ditautkan hanya dapat dibaca pengunggahnya; foto yang terikat mengikuti akses pengajuan. Menghapus foto dari formulir tidak langsung menghapus berkas server; pemeliharaan retensi dilakukan secara eksplisit.

Persetujuan nama Vendor/petugas dicatat bersama waktu server. QR final membuka `/api/verify/:id`, yang menampilkan status ringkas penerbitan/masa berlaku tanpa data kontak, foto, checklist, atau audit. **QR bukan tanda tangan elektronik tersertifikasi dan tidak menggantikan prosedur resmi perusahaan.** Karena belum dihosting dan memakai loopback, tautan QR hanya bekerja pada komputer yang menjalankan server, bukan dari kamera HP lain.

Masa berlaku dihitung satu bulan kalender sejak penerbitan, termasuk seluruh hari terakhir bulan tujuan. Server memeriksa masa berlaku untuk tindakan masuk/memuat; pastikan waktu dan zona waktu komputer benar. Permit dicabut/kedaluwarsa tidak dapat mengizinkan masuk atau memuat; pengembalian armada yang sudah masuk tetap dapat dicatat.

## Penyimpanan, backup, dan pemulihan

Data default:

- `data/armada.sqlite`: akun/hash password, sesi, direktori, pengajuan, konfigurasi, audit, metadata foto, status baca.
- `data/photos/<id>.jpg`: foto privat.
- `data.lock`: pengunci direktori selama server/operasi eksklusif berjalan.

SQLite menggunakan WAL, foreign keys, dan transaksi IMMEDIATE untuk perubahan workflow. Gunakan satu proses server per direktori data. Setelah crash, lock dapat tertinggal: pastikan PID/proses lama benar-benar berhenti sebelum menghapus `data.lock` secara manual. Jangan menghapus lock proses yang masih aktif.

Backup ke **folder baru di luar direktori data**:

```powershell
npm run backup -- ./backups/armada-cadangan
```

Backup menyertakan snapshot SQLite, seluruh foto yang direferensikan snapshot, serta manifest SHA-256. Sesi aktif tidak disertakan. Backup boleh dibuat saat server berjalan; foto yang direferensikan tetap immutable. Backup tidak dienkripsi dan mencakup informasi pribadi serta hash password: simpan secara privat dan salin ke media terpisah.

Untuk memulihkan, hentikan server dahulu:

```powershell
npm run restore -- ./backups/armada-cadangan
```

Tujuan yang sudah berisi ditolak. Jika memang akan menggantinya, buat backup data sekarang terlebih dahulu, lalu:

```powershell
npm run restore -- ./backups/armada-cadangan --replace
```

Restore memeriksa versi skema, integritas database, referensi, ukuran, serta checksum database/foto sebelum cutover. Direktori sebelumnya dipertahankan dengan akhiran `before-restore-<id>` bila diganti. Semua pengguna harus login kembali.

Purge hanya dijalankan setelah server berhenti dan dengan konfirmasi eksplisit:

```powershell
npm run purge -- --confirm
```

Default hanya menghapus foto tidak terikat yang lebih lama dari 24 jam. Opsi `--before <ISO>` mengubah batas; `--include-bound` mengizinkan pemrosesan foto permit ditolak atau permit terbit yang dicabut/kedaluwarsa, setelah pengajuan tidak berubah lebih dari 365 hari. Penghapusan foto terikat dicatat dalam audit. Jangan menjalankan purge tanpa memahami retensi dokumen perusahaan.

Data demo lama dalam browser **tidak diimpor otomatis** dan tidak dihapus oleh server. Backup JSON demo browser bukan format backup SQLite baru. Tidak ada fallback ke data contoh bila API gagal.

## Kontrak API lokal

Respons error berbentuk `{ "message": "..." }`: 400 validasi, 401 sesi, 403 kewenangan/origin, 404 data tidak tersedia pada scope akun, 409 konflik versi/keunikan. Frontend menunggu respons sebelum menampilkan sukses atau berpindah setelah simpan.

| Endpoint | Fungsi |
|---|---|
| `GET /api/health` | Kesehatan proses |
| `GET /api/session` | Identitas sesi atau null |
| `POST /api/login`, `POST /api/logout` | Masuk/keluar |
| `GET /api/directory` | Direktori sesuai scope akun |
| `POST /api/directory/action` | CRUD/aktivasi akun, organisasi, yard oleh Admin |
| `GET /api/permits` | Snapshot pengajuan sesuai scope dan konfigurasi nomor |
| `POST /api/permits/action` | Draft, submit, review, keputusan, renewal, pencabutan, UT, konfigurasi |
| `POST /api/photos` | Satu unggahan multipart dengan field `file` |
| `GET /api/photos/:id` | Foto dengan otorisasi |
| `GET /api/notifications/read`, `PUT /api/notifications/read` | Status baca per akun |
| `GET /api/verify/:id` | Status ringkas publik pemegang referensi permit |

Mutasi memerlukan `X-Armada-Request: 1`; jika `Origin` disertakan, nilainya harus sesuai konfigurasi. Tidak ada CORS publik. Klien berada di `src/lib/api.ts`; jangan menyimpan password/token ke browser storage atau mengirim identitas aktor sebagai sumber kewenangan.

## Pemeriksaan

Dengan Node 24:

```powershell
npm test
npm run lint
npm run format:check
npm run build
```

Runner menjalankan `*.test.ts`/`*.test.tsx` dalam `src` dan `server` secara berurutan. Regresi backend menggunakan server HTTP nyata dan database sementara, termasuk isolasi organisasi, konflik review, lampiran, pencabutan, retensi sesi setelah reset/nonaktif, serta backup/restore. Pengujian React memakai API nyata melalui adaptor transport cookie untuk jsdom; tidak menyediakan respons API palsu. Pemeriksaan DOM tidak menggantikan pengujian kamera fisik atau keabsahan dokumen perusahaan.

## Perubahan backend lokal

- Mengganti autentikasi demo dan penyimpanan browser dengan sesi server, password per akun, dan SQLite.
- Memindahkan otorisasi, workflow, nomor unik, audit, serta validasi lampiran ke server.
- Menghubungkan tindakan frontend secara asinkron, mempertahankan guard perubahan belum disimpan dan konflik editor.
- Mengganti backup/reset JSON browser dengan CLI backup/restore database dan foto; menghapus jalur penyimpanan demo yang sudah tidak dipakai.
- Mempertahankan identitas/layout ARMADA, pola tabel/form/dialog, dan pembagian pekerjaan Vendor/Safety/Admin. Tidak menambahkan aset atau desain baru.

## Verifikasi lokal

- 90 pengujian perilaku lulus pada pemeriksaan akhir, termasuk HTTP nyata untuk workflow/isolasi/konflik/backup serta provider React dengan API nyata. Dataset pengujian dipisahkan sebagai fixture; tes yang hanya memeriksa isi fixture dan salinan URL tidak dipertahankan.
- TypeScript, ESLint, build Vite, dan pemeriksaan format dijalankan. Node 24 portabel digunakan karena Node bawaan lingkungan masih 18.
- Browser produksi: password salah ditolak; Admin menambah yard dan akun Safety lalu reload; Vendor menyimpan draft belum lengkap, mengunggah foto STNK, dan memuat ulang data/foto; Safety memulai review, mengisi cross-check, menerbitkan permit, mencatat masuk dan keputusan UT, lalu mencabut permit. Endpoint verifikasi berubah dari aktif menjadi dicabut.
- Konflik editor diuji terhadap penyimpanan lain melalui HTTP: respons 409 tidak menimpa perubahan server dan input editor tetap tersedia. Membatalkan dialog tinggalkan halaman mempertahankan input.
- Dokumen dengan dua QR diamati. Form Vendor pada 390 px memiliki lebar dokumen sama dengan viewport. Browser yang diperiksa tidak mencatat page error; pasangan teks isian `#263B54` pada putih memiliki kontras terukur 11,44:1.
- Bootstrap CLI, launcher dev, proxy Vite, dan login admin pada database baru dijalankan. Database baru berisi satu admin tanpa organisasi, yard, atau permit contoh. Shutdown/restart Windows diperiksa setelah perbaikan pelepasan lock.

Pemeriksaan memakai database sementara terpisah dari `./data`, bukan data pengguna. Batas verifikasi: kamera perangkat fisik, pemindaian QR dari HP lain, layanan hosting, dan keabsahan izin perusahaan tidak diuji.
