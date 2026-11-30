// Rekonstruksi: file asli tidak pernah masuk repo karena pola `.gitignore` `data/`.
// Judul item 1-26 adalah rekonstruksi operasional. Ganti dengan checklist resmi perusahaan
// sebelum dipakai untuk menerbitkan izin.
import type { CheckResult, ChecklistDefinition } from '../types';

export const GROUPS: Record<string, { title: string; tag?: string }> = {
  A: { title: 'Kondisi Kendaraan' },
  B: { title: 'Perlengkapan Keselamatan' },
  C: { title: 'Referensi Tambahan', tag: 'Hanya referensi; tidak menghambat pengajuan.' },
  D: { title: 'Sistem Beban dan Pengikat' },
  E: { title: 'Operasional dan Komunikasi' },
  F: { title: 'Dokumen dan Identitas', tag: 'Foto wajib pada item 27-31.' },
};

const PHYSICAL = 'Periksa langsung pada unit';
const FUNCTION = 'Uji fungsi saat mesin menyala';
const CAMERA = 'Ambil foto langsung melalui kamera';
const FILE = 'Kamera atau pilih berkas JPEG/PNG/WEBP';

export const CHECKLIST: ChecklistDefinition[] = [
  { id: 1, group: 'A', title: 'Ban dan tekanan angin layak serta tidak retak', priority: 'green', method: PHYSICAL },
  { id: 2, group: 'A', title: 'Sistem rem utama dan rem parkir berfungsi normal', priority: 'green', method: FUNCTION },
  { id: 3, group: 'A', title: 'Lampu utama, lampu rem, sein, dan lampu mundur berfungsi', priority: 'green', method: FUNCTION },
  { id: 4, group: 'A', title: 'Kaca depan, kaca spion, dan wiper bersih serta tidak retak', priority: 'green', method: PHYSICAL },
  { id: 5, group: 'B', title: 'APAR tersedia, tekanan normal, dan belum kedaluwarsa', priority: 'yellow', method: PHYSICAL },
  { id: 6, group: 'B', title: 'Segitiga pengaman, dongkrak, dan kunci roda tersedia', priority: 'yellow', method: PHYSICAL },
  { id: 7, group: 'B', title: 'Kotak P3K tersedia dan isinya lengkap', priority: 'yellow', method: PHYSICAL },
  { id: 8, group: 'B', title: 'Ganjal roda dan alat bantu perbaikan tersedia', priority: 'yellow', method: PHYSICAL },
  { id: 9, group: 'C', title: 'Kebersihan bak, lantai, dan dinding cargo', priority: 'blue', method: PHYSICAL },
  { id: 10, group: 'C', title: 'Terpal atau penutup muatan tersedia dan tidak sobek', priority: 'blue', method: PHYSICAL },
  { id: 11, group: 'C', title: 'Klakson dan alarm mundur berfungsi', priority: 'blue', method: FUNCTION },
  { id: 12, group: 'C', title: 'Kebersihan dan kelengkapan kabin pengemudi', priority: 'blue', method: PHYSICAL },
  { id: 13, group: 'C', title: 'Pendingin kabin dan kipas berfungsi', priority: 'blue', method: FUNCTION },
  { id: 14, group: 'C', title: 'Bagian bawah unit bersih dan bebas ceceran oli', priority: 'blue', method: PHYSICAL },
  { id: 15, group: 'D', title: 'Rangka dan chassis tidak bengkok, retak, atau korosi berat', priority: 'green', method: PHYSICAL },
  { id: 16, group: 'D', title: 'Sistem hidrolik lowbed naik-turun berfungsi tanpa kebocoran', priority: 'yellow', method: FUNCTION },
  { id: 17, group: 'D', title: 'Twist lock, pengunci, dan stopper berfungsi', priority: 'green', method: FUNCTION },
  { id: 18, group: 'D', title: 'Rantai, strap, dan pengikat muatan layak pakai', priority: 'yellow', method: PHYSICAL },
  { id: 19, group: 'D', title: 'Tidak ada kebocoran oli, bahan bakar, atau udara tekan', priority: 'green', method: PHYSICAL },
  { id: 20, group: 'D', title: 'PTO dan sistem tambahan berfungsi sesuai tipe armada', priority: 'yellow', method: FUNCTION },
  { id: 21, group: 'E', title: 'Alat komunikasi atau radio tersedia dan berfungsi', priority: 'yellow', method: FUNCTION },
  { id: 22, group: 'E', title: 'Perangkat GPS atau pelacak aktif dan terhubung', priority: 'yellow', method: PHYSICAL },
  { id: 23, group: 'E', title: 'Surat jalan dan kartu pengemudi tersedia di kabin', priority: 'yellow', method: PHYSICAL },
  { id: 24, group: 'E', title: 'Alat pelindung diri pengemudi tersedia dan layak', priority: 'yellow', method: PHYSICAL },
  { id: 25, group: 'E', title: 'Rambu dan stiker identitas armada terpasang', priority: 'blue', method: PHYSICAL },
  { id: 26, group: 'E', title: 'Perlengkapan darurat di kabin bersih dan siap pakai', priority: 'blue', method: PHYSICAL },
  { id: 27, group: 'F', title: 'STNK armada masih berlaku', priority: 'yellow', method: FILE, document: 'STNK' },
  { id: 28, group: 'F', title: 'KIR (uji berkala) masih berlaku', priority: 'yellow', method: FILE, document: 'KIR' },
  { id: 29, group: 'F', title: 'SIM Driver masih berlaku', priority: 'yellow', method: FILE, document: 'SIM' },
  { id: 30, group: 'F', title: 'KTP sopir sesuai identitas pengemudi', priority: 'yellow', method: CAMERA, document: 'KTP Sopir' },
  { id: 31, group: 'F', title: 'KTP kernet, atau N/A bila armada tanpa kernet', priority: 'yellow', method: CAMERA, document: 'KTP Kernet', naMeansAbsent: true },
];

export function emptyChecklist(): Record<number, CheckResult> {
  return Object.fromEntries(CHECKLIST.map(item => [item.id, { condition: '', note: '' }]));
}
