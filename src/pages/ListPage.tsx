import { useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../store';
import PermitTable from '../components/PermitTable';
import { Button } from '../components/ui/button';
import VendorSubmissionsPage from './VendorSubmissionsPage';
import { permitsCsv, readPermitQuery, selectPermitRows } from '../lib/permitTable';
export default function ListPage({ permitMode = false }: { permitMode?: boolean }) {
 const { permits, role } = useApp(); const [params] = useSearchParams();
 const data = permitMode ? permits.filter(item => item.status === 'issued') : permits;
 const { matching } = selectPermitRows(data, readPermitQuery(params));
 function download() {
  const csv = permitsCsv(matching);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'armada-permit.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast.success('Unduhan CSV dimulai. Periksa daftar unduhan browser.');
 }
 if (role === 'vendor') return <VendorSubmissionsPage/>;
 return <div className="stack">
  <div className="page-heading">
   <div><p className="page-kicker">{permitMode ? 'DOKUMEN PERMIT' : 'MANAJEMEN ARMADA'}</p><h1>{permitMode ? 'Permit terbit' : 'Daftar Armada Permit'}</h1><p className="page-description">{permitMode ? role === 'admin' ? 'Pantau dan baca dokumen permit yang telah diterbitkan.' : 'Dokumen permit yang telah diterbitkan siap dicetak oleh officer.' : role === 'admin' ? 'Telusuri seluruh pengajuan kelayakan armada dalam mode monitoring.' : 'Kelola dan telusuri seluruh pengajuan kelayakan armada.'}</p></div>
   <Button variant="outline" onClick={download}><Download size={17}/>Ekspor CSV</Button>
  </div>
  {permitMode && <p className="alert">{role === 'admin' ? 'Portal Admin hanya untuk monitoring dan pratinjau permit. Persetujuan, penerbitan, dan cetak dilakukan Safety / Pre-Delivery Officer melalui Portal Operasional. Konfigurasi penomoran dikelola melalui Pengaturan Admin.' : 'Akun Safety atau Pre-Delivery menyetujui sekaligus menerbitkan permit setelah satu checklist pemeriksaan lengkap, lalu dapat mencetaknya. Kode surat dipilih dari konfigurasi, bukan tipe armada.'}</p>}
  <PermitTable permits={data} permitMode={permitMode}/>
 </div>;
}
