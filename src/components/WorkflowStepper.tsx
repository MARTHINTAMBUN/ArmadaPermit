import { Check, X } from 'lucide-react';
import type { Status } from '../types';
const steps = ['Draft', 'Diajukan', 'Safety / Pre-Delivery', 'Permit terbit'];
export default function WorkflowStepper({ status }: { status: Status }) {
 const position = { draft: 0, submitted: 1, safety_review: 2, issued: 3, revision: 0, rejected: -1 }[status];
 return <div className="workflow-wrap"><ol className="workflow-stepper" aria-label="Proses pengajuan">{steps.map((step, index) => <li key={step} className={index < position ? 'done' : index === position ? 'active' : ''} aria-current={index === position ? 'step' : undefined}><span>{index < position ? <Check size={14}/> : index + 1}</span><small>{step}</small></li>)}</ol>{status === 'revision' && <p className="alert alert-warning">Pengajuan dikembalikan ke pembuat. Setelah diperbaiki dan diajukan ulang, salah satu petugas Safety atau Pre-Delivery memeriksa checklist dari awal.</p>}{status === 'rejected' && <p className="alert alert-error"><X size={16}/>Pengajuan ditolak dan tidak dapat diubah.</p>}</div>;
}
