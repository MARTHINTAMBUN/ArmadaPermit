import { PortalLink as Link } from '../components/PortalLink';
import type { CSSProperties } from 'react';
import { ArrowRight, BarChart3, ClipboardList, Clock3, FileCheck2, FileText, RotateCcw, ShieldCheck } from 'lucide-react';
import { useApp } from '../store';
import PermitTable from '../components/PermitTable';
import OfficerDashboardPage from './OfficerDashboardPage';
import { Button } from '../components/ui/button';
import { formatDate } from '../lib/workflow';
import { STATUS_LABELS, type Status } from '../types';
import { permitActivity, permitActivityShares } from '../lib/permitActivity';
export default function DashboardPage() {
  const { role } = useApp();
  return role === 'admin' ? <AdminDashboard/> : <OfficerDashboardPage/>;
}

function AdminDashboard() {
  const { permits } = useApp();
  const count = (statuses: Status[]) => permits.filter(permit => statuses.includes(permit.status)).length;
  const stats = [
    { title: 'Total pengajuan', value: permits.length, icon: ClipboardList, caption: 'Seluruh pengajuan armada', query: '', tone: 'navy' },
    { title: 'Menunggu pemeriksaan', value: count(['submitted', 'safety_review']), icon: ShieldCheck, caption: 'Safety / Pre-Delivery', query: 'waiting_safety', tone: 'amber' },
    { title: 'Perlu revisi', value: count(['revision']), icon: RotateCcw, caption: 'Dikembalikan kepada vendor', query: 'revision', tone: 'blue' },
    { title: 'Permit terbit', value: count(['issued']), icon: FileCheck2, caption: 'Dokumen sudah diterbitkan', query: 'issued', tone: 'green' },
  ];
  const statuses: Status[] = ['draft', 'submitted', 'safety_review', 'revision', 'issued', 'rejected'];
  const statusRows = statuses.map(status => {
    const total = count([status]);
    const percentage = permits.length ? total / permits.length * 100 : 0;
    return { status, total, percentage, display: percentage.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
  });
  const activities = permits.flatMap(permit => permit.history.map(entry => ({ ...entry, number: permit.number, permitId: permit.id }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const days = permitActivity(permits);
  const max = Math.max(1, ...days.map(day => day.total));
  const share = permitActivityShares(days);
  return <div className="stack dashboard-page">
    <div className="page-heading"><div><p className="page-kicker">MONITORING KESELURUHAN</p><h1>Dashboard Super Admin</h1><p className="page-description">Pantau pengajuan seluruh organisasi, distribusi status, dan audit tanpa mengambil keputusan pemeriksaan atau operasional UT.</p></div><Button asChild><Link to="/pengajuan"><ClipboardList size={18}/>Lihat semua pengajuan</Link></Button></div>
    <div className="dashboard-notice"><span className="notice-mark"><ShieldCheck size={22}/></span><div><strong>Monitoring dan administrasi</strong><p>Pemeriksaan serta tindak lanjut UT dilakukan Safety / Pre-Delivery melalui dashboard operasional. Akun dan penomoran surat dikelola melalui menu administrasi.</p></div></div>
    <div className="stats-grid">{stats.map(stat => <Link to={`/pengajuan${stat.query ? `?status=${stat.query}` : ''}`} className="stat-card" key={stat.title}><div className="stat-top"><span>{stat.title}</span><span className={`stat-icon tone-${stat.tone}`}><stat.icon size={21}/></span></div><strong className="stat-number">{stat.value.toLocaleString('id-ID')}</strong><p>{stat.caption}</p></Link>)}</div>
    <div className="secondary-stats"><Link to="/pengajuan?status=draft"><FileText size={17}/><span>Draft</span><strong>{count(['draft'])}</strong></Link><Link to="/pengajuan?status=submitted"><ClipboardList size={17}/><span>Baru diajukan</span><strong>{count(['submitted'])}</strong></Link><Link to="/pengajuan?status=rejected"><FileText size={17}/><span>Ditolak</span><strong>{count(['rejected'])}</strong></Link></div>
    <div className="analytics-grid"><section className="panel"><div className="panel-header"><div><h2>Aktivitas pengajuan</h2><p className="muted text-sm">Jumlah dan persentase pengajuan dalam 7 hari terakhir</p></div><span className="period-label">7 hari terakhir</span></div>{share.total > 0 ? <><div className="chart-body"><div className="chart-y"><span>{max}</span><span>{Math.floor(max / 2)}</span><span>0</span></div><div className="bar-chart" role="img" aria-label={`Pengajuan 7 hari: ${share.days.map(day => `${day.label} ${day.total} pengajuan, ${day.display} persen`).join(', ')}. Total ${share.total} pengajuan.`}>{share.days.map((day, index) => <div className="bar-column" key={index}><span className="bar-value">{day.total}</span><div className="bar-track"><div className={`chart-bar ${index === 6 ? 'today' : ''}`} style={{ '--share-ratio': `${day.total / max * 100}%`, '--share-min': day.total ? '6px' : '0' } as CSSProperties}/></div><span className="bar-label">{day.label}</span><span className="bar-share">{day.display}%</span></div>)}</div></div><p className="chart-note muted">{`Total ${share.total} pengajuan pada 7 hari ini. Persentase adalah porsi harian dari total tersebut${share.rounded ? '; pembulatan satu desimal dapat membuat jumlahnya tidak tepat 100%' : ''}.`}</p></> : <div className="chart-empty"><BarChart3 size={28} aria-hidden="true"/><h3>Belum ada aktivitas pengajuan</h3><p>Belum ada pengajuan dalam 7 hari terakhir, sehingga persentase belum dapat dihitung.</p><Link className="text-link" to="/pengajuan">Buka daftar pengajuan <ArrowRight size={16}/></Link></div>}</section>
      <section className="panel" aria-labelledby="status-summary-title">
        <div className="panel-header">
          <div><h2 id="status-summary-title">Ringkasan status</h2><p className="muted text-sm">Jumlah dan persentase dari seluruh pengajuan</p></div>
          <span className="period-label">{permits.length} pengajuan</span>
        </div>
        <div className="status-distribution">
          {permits.length ? statusRows.map(({ status, total, percentage, display }) => <Link to={`/pengajuan?status=${status}`} key={status}>
            <div className="distribution-label">{STATUS_LABELS[status]}</div>
            <div className="distribution-values"><span>{total} pengajuan</span><strong>{display}%</strong></div>
            <div className="distribution-track" aria-hidden="true"><div className="distribution-fill" style={{ width: `${percentage}%` }}/></div>
          </Link>) : <div className="distribution-empty"><p>Belum ada pengajuan, sehingga persentase status belum dapat dihitung.</p><Link className="text-link" to="/pengajuan">Buka daftar pengajuan</Link></div>}
        </div>
        {permits.length > 0 && <p className="chart-note muted">Persentase = jumlah per status ÷ {permits.length} pengajuan × 100%. Pembulatan satu desimal dapat membuat total tidak tepat 100%.</p>}
      </section></div>
    <section><div className="section-heading"><div><h2>Pengajuan terbaru</h2><p className="muted">Pantau progres dan tindak lanjut pengajuan armada.</p></div><Link to="/pengajuan" className="text-link">Lihat semua <ArrowRight size={16}/></Link></div><PermitTable permits={permits} compact/></section>
    <section className="panel"><div className="panel-header"><h2>Aktivitas terakhir</h2><Link to="/riwayat" className="text-link">Lihat riwayat <ArrowRight size={16}/></Link></div><div className="recent-activity">{activities.map(entry => <Link key={entry.id} to={`/pengajuan/${entry.permitId}`}><span className="activity-icon"><Clock3 size={17}/></span><div><strong>{entry.action}</strong><p>{entry.number} · {entry.actor}</p></div><time>{formatDate(entry.date)}</time></Link>)}</div></section>
  </div>;
}
