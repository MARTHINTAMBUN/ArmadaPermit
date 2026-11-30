import { SignatureQR } from '../components/Signature';
import { useParams } from 'react-router-dom';
import { PortalLink as Link } from '../components/PortalLink';
import { toast } from 'sonner';
import { useApp } from '../store';
import { formatDate } from '../lib/workflow';
import { PERMIT_SUMMARY_CONDITIONS, summarizePermitReview } from '../lib/permitSummary';
import StatusBadge from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { ROLE_LABELS } from '../types';
import type { Permit } from '../types';
import PermitValidity from '../components/PermitValidity';
import { permitValidity } from '../lib/validity';

const percentageFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });


export default function PermitPage() {
  const { id } = useParams();
  const { permits, role, ready, error, refresh } = useApp();
  if (!ready) return <section className="panel empty-state">
    <h1>{error ? 'Data permit belum dapat dimuat' : 'Memuat permit...'}</h1>
    {error
      ? <><p role="alert">{error}</p><Button variant="outline" onClick={() => { void refresh(); }}>Coba muat data lagi</Button></>
      : <p role="status">Membaca pengajuan dari server lokal.</p>}
  </section>;
  const permit = permits.find((item) => item.id === id);
  if (!permit) return <section className="panel empty-state">
    <h1>Permit tidak ditemukan</h1>
    <p>Permit ini tidak tersedia pada data yang terlihat untuk akun Anda. Pilih pengajuan yang sudah terbit dari daftar permit, atau muat ulang untuk membaca data terbaru dari server lokal.</p>
    <Button asChild variant="outline"><Link to="/permit">Kembali ke daftar permit</Link></Button>
  </section>;
  if (permit.status !== 'issued' || !permit.safety?.items) return <section className="panel empty-state">
    <h1>Permit belum dapat ditampilkan</h1>
    <StatusBadge status={permit.status} />
    <p>Dokumen permit hanya tersedia setelah Safety / Pre-Delivery menerbitkan permit dengan hasil checklist pemeriksaan.</p>
    <Button asChild variant="outline"><Link to={`/pengajuan/${permit.id}`}>Lihat detail pengajuan</Link></Button>
  </section>;
  return <PermitDocument key={`${permit.id}:${permit.status}:${role}`} permit={permit} />;
}

function PermitDocument({ permit }: { permit: Permit }) {
  const { role } = useApp();
  const isOfficer = role === 'safety';
  const validity = permitValidity(permit);
  const review = permit.safety!;
  const summary = summarizePermitReview(review.items);


  function printPermit() {
    if (!isOfficer || permit.status !== 'issued' || !permit.permitNumber) {
      toast.error('Cetak hanya tersedia bagi Safety / Pre-Delivery Officer setelah permit diterbitkan.');
      return;
    }
    window.print();
  }

  return <div className="stack">
    <header className="page-heading no-print">
      <div><Link className="text-link inline-flex min-h-11 items-center" to="/permit">Kembali ke daftar permit</Link><h1>Permit izin masuk UT</h1><p className="page-description">{permit.number} · {permit.vendor} · {permit.plate}</p></div>
      <div className="toolbar flex-wrap"><StatusBadge status={permit.status} /><Button asChild variant="outline"><Link to={`/pengajuan/${permit.id}`}>Detail pengajuan</Link></Button>{isOfficer && permit.permitNumber && <Button onClick={printPermit}>Cetak / simpan PDF</Button>}</div>
    </header>

    <div className="alert alert-warning no-print"><strong>Catatan penerbitan server lokal.</strong> Data dan dokumen tersimpan di database pada komputer ini. QR dapat memeriksa status penerbitan, tetapi tidak menggantikan verifikasi resmi perusahaan atau tanda tangan elektronik tersertifikasi.</div>
    {!isOfficer && <div className="alert no-print" role="status">Peran aktif: {ROLE_LABELS[role]}. Anda hanya dapat membaca dokumen. Hanya Safety / Pre-Delivery Officer yang dapat mencetak permit terbit; Admin tetap mengelola konfigurasi nomor.</div>}
    {!permit.permitNumber && <div className="alert alert-error no-print">Data nomor permit terbit tidak tersedia. Dokumen tidak dapat dicetak. Kembali ke detail pengajuan untuk melihat riwayat.</div>}
    <div className="no-print"><PermitValidity permit={permit}/></div>
    {(!permit.vendorSignature || !review.signature) && <div className="alert alert-warning no-print">Sebagian tanda tangan QR tidak tercatat pada data historis ini. Dokumen hanya menampilkan bukti yang tersimpan; tanda tangan tidak dibuat ulang dari nama pemeriksa. Lihat detail pengajuan untuk riwayat.</div>}

    <div className={`permit-preview${isOfficer && permit.permitNumber ? '' : ' no-print'}`}>
      <article className="permit-paper relative" aria-label="Pratinjau dokumen permit A4">
        <div aria-hidden="true" className="permit-watermark pointer-events-none absolute inset-0 overflow-hidden">{[1, 2, 3].map(copy => <span key={copy}>MARKETING</span>)}</div>
        <div className="relative z-10 stack">
          <header className="border-b-2 border-slate-800 pb-5 text-center">
            <p className="text-sm font-semibold">ARMADA PERMIT MANAGEMENT SYSTEM</p>
            <h2 className="mt-3 text-2xl font-bold">PERMIT IZIN MASUK UT</h2>
            <p className="mt-2 break-words font-semibold">Nomor: {permit.permitNumber || 'Nomor tidak tersedia'}</p>
            <p className="permit-status-note">Belum mengizinkan memuat / mengangkut unit. Keputusan Safety / Pre-Delivery dicatat setelah armada masuk UT.</p>
          </header>

          <section><table className="permit-summary permit-identity">
            <caption>Identitas pengajuan</caption>
            <tbody>
              <tr><th scope="row">Nomor pengajuan</th><td>{permit.number}</td></tr>
              <tr><th scope="row">Vendor</th><td>{permit.vendor}</td></tr>
              <tr><th scope="row">PIC vendor</th><td>{permit.pic}</td></tr>
              <tr><th scope="row">Email / telepon</th><td>{permit.email} / {permit.phone}</td></tr>
              <tr><th scope="row">Lokasi yard</th><td>{permit.yard}</td></tr>
              <tr><th scope="row">Nomor polisi</th><td className="font-semibold">{permit.plate}</td></tr>
              <tr><th scope="row">Jenis armada</th><td>{permit.fleetType}{permit.otherType ? ` (${permit.otherType})` : ''}</td></tr>
            </tbody>
          </table></section>

          <section className="border-y border-slate-300 py-4">
            <table className="permit-summary" aria-describedby="permit-status-help">
              <caption>Ringkasan status pemeriksaan</caption>
              <thead><tr><th scope="col" rowSpan={2}>Jenis pemeriksaan</th><th scope="colgroup" colSpan={3}>Safety / Pre-Delivery</th></tr><tr>{PERMIT_SUMMARY_CONDITIONS.map(condition => <th scope="col" key={condition}>{condition}</th>)}</tr></thead>
              <tbody>{summary.groups.map(row => <tr key={row.group}><th scope="row">{row.title}</th>{PERMIT_SUMMARY_CONDITIONS.map(condition => <td key={condition}>{row.counts[condition]} ({percentageFormat.format(row.percentages[condition])}%)</td>)}</tr>)}</tbody>
              <tfoot><tr><th scope="row">Total ({summary.overall.total} item)</th>{PERMIT_SUMMARY_CONDITIONS.map(condition => <td className="font-semibold" key={condition}>{summary.overall.counts[condition]} ({percentageFormat.format(summary.overall.percentages[condition])}%)</td>)}</tr></tfoot>
            </table>
            <p className="permit-status-note" id="permit-status-help">Jumlah item (% dari total baris). Termasuk N/A; Lashing opsional tidak dihitung. Pembulatan maks. 1 desimal; total persentase dapat tidak tepat 100%.</p>
            {summary.overall.missing > 0 && <p className="permit-status-note"><strong>Data belum lengkap:</strong> {summary.overall.missing} dari {summary.overall.total} item belum tercatat ({percentageFormat.format(summary.overall.missing / summary.overall.total * 100)}%). Hasil yang belum tercatat tidak dianggap OK atau N/A.</p>}
            <dl className="info-list mt-4"><div><dt>Pemeriksa tercatat</dt><dd>{review.name || 'Tidak tercatat'}</dd></div><div><dt>Tanggal review</dt><dd>{formatDate(review.date)}</dd></div></dl>
          </section>

          <div className="signature-grid">
            <section className="min-w-0 border-t border-slate-300 pt-4"><h3>Vendor</h3><SignatureQR permitId={permit.id} reference={permit.number} role="Vendor" signature={permit.vendorSignature}/></section>
            <section className="min-w-0 border-t border-slate-300 pt-4"><h3 className="font-semibold">Safety / Pre-Delivery Officer</h3><SignatureQR permitId={permit.id} reference={permit.number} role="Safety / Pre-Delivery Officer" signature={review.signature}/></section>
          </div>

          <section className="border-t border-slate-300 pt-4"><h3 className="mb-3 font-semibold">Penerbitan permit</h3><dl className="info-list">
            <div><dt>Tanggal pengajuan dibuat</dt><dd>{formatDate(permit.createdAt)}</dd></div>
            <div><dt>Tanggal penerbitan</dt><dd>{permit.issuedAt && validity.validUntil ? formatDate(permit.issuedAt) : 'Tidak tercatat atau tidak valid'}</dd></div>
            <div><dt>Masa berlaku</dt><dd>1 bulan sejak tanggal penerbitan</dd></div>
            <div><dt>Berlaku sampai</dt><dd>{validity.validUntil ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(validity.validUntil)) + ' (hingga akhir hari)' : 'Tanggal penerbitan tidak tercatat atau tidak valid'}</dd></div>
            <div><dt>Status masa berlaku</dt><dd>{validity.label}</dd></div>
            {permit.revokedAt && <div><dt>Pencabutan</dt><dd>{formatDate(permit.revokedAt)} · {permit.revokedBy || 'Petugas'}<br/>{permit.revocationReason || 'Alasan tidak tercatat'}</dd></div>}
            <div><dt>Kode surat</dt><dd>{permit.permitCode || 'Tidak tercatat'}</dd></div>
            <div><dt>Nomor permit</dt><dd className="break-words">{permit.permitNumber || 'Tidak tercatat'}</dd></div>
          </dl></section>

          <footer className="border-t-2 border-slate-800 pt-4 text-sm"><p className="font-bold">CATATAN PENERBITAN ARMADA LOKAL</p><p className="mt-2">Data penerbitan dan persetujuan dicatat di server lokal. QR membuka status permit terkini pada komputer yang menjalankan server, bukan tanda tangan elektronik tersertifikasi. Keabsahan izin operasional tetap mengikuti prosedur persetujuan resmi perusahaan.</p></footer>
        </div>
      </article>
    </div>

    {isOfficer && permit.permitNumber && <p className="muted no-print">Gunakan tombol Cetak / simpan PDF. Pada dialog browser pilih kertas A4; hanya dokumen permit yang disertakan dalam tata letak cetak.</p>}
  </div>;
}
