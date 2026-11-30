import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useParams } from 'react-router-dom';
import { PortalLink as Link, usePortalPath } from '../components/PortalLink';
import { toast } from 'sonner';
import { useApp } from '../store';
import type { ArmadaInfo, Permit } from '../types';
import { CHECKLIST, emptyChecklist } from '../data/checklist';
import { checklistReadiness, checklistSummary, crewAbsent, infoSchema, submissionIssues } from '../lib/workflow';
import ChecklistEditor from '../components/ChecklistEditor';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { SignatureInput } from '../components/Signature';
import { useAuth } from '../auth';
import { useDirectory } from '../directory';
import { useUnsavedChanges } from '../navigation';

const STEPS = ['Informasi Armada', 'Checklist Kelayakan', 'Review & Submit'];
const FLEET_TYPES = ['Lowbed', 'Trailer', 'Dolly', 'Lainnya'];
const EMPTY_INFO: ArmadaInfo = { yard: '', pic: '', vendor: '', email: '', phone: '', fleetType: '', otherType: '', plate: '' };
const isOtherType = (value: string) => value === 'Lainnya';

function getInfo(permit?: Permit): ArmadaInfo {
  if (!permit) return { ...EMPTY_INFO };
  return { yard: permit.yard, pic: permit.pic, vendor: permit.vendor, email: permit.email, phone: permit.phone, fleetType: permit.fleetType, otherType: permit.otherType, plate: permit.plate };
}

export default function WizardPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const portalPath = usePortalPath();
  const { permits, role, saveDraft, submitPermit } = useApp();
  const existing = permits.find((permit) => permit.id === id);
  const { account } = useAuth();
  const { organizations, yards } = useDirectory();
  const organization = organizations.find(item => item.id === account?.organizationId);
  const originalUpdatedAt = useRef(existing?.updatedAt);
  const loadedId = useRef<string | undefined>(id);
  const [step, setStep] = useState(0);
  const [checklist, setChecklist] = useState<Permit['checklist']>(() => existing?.checklist ?? emptyChecklist());
  const [checklistImageBusy, setChecklistImageBusy] = useState<Record<number, boolean>>({});
  const [signerName, setSignerName] = useState('');
  const [signatureConfirmed, setSignatureConfirmed] = useState(false);
  const [changed, setChanged] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState('');
  const issueRef = useRef<HTMLDivElement>(null);
  const initialInfo = { ...getInfo(existing), ...(!existing ? { pic: account?.name ?? '', email: account?.email ?? '' } : {}), vendor: organization?.name ?? existing?.vendor ?? '' };
  const form = useForm<ArmadaInfo>({ resolver: zodResolver(infoSchema), defaultValues: initialInfo, mode: 'onTouched', shouldUnregister: false });
  const { register, watch, getValues, reset, trigger, setValue, formState: { errors, isDirty } } = form;
  const info = watch();
  const processingImages = Object.values(checklistImageBusy).some(Boolean);
  const busy = saving || processingImages;
  const unsaved = changed || isDirty || Boolean(signerName.trim()) || signatureConfirmed;
  const { runWithoutGuard } = useUnsavedChanges(unsaved || processingImages);
  const summary = checklistSummary(checklist);
  const readiness = checklistReadiness(checklist);
  const readyItems = readiness.ready;
  const requiredItems = readiness.required;
  const findings = CHECKLIST.filter((item) => ['NOT OK', 'N/A'].includes(checklist[item.id]?.condition ?? ''));

  useEffect(() => {
    if (loadedId.current === id) return;
    loadedId.current = id;
    originalUpdatedAt.current = existing?.updatedAt;
    reset({ ...getInfo(existing), vendor: organization?.name ?? existing?.vendor ?? '' });
    setChecklist(existing?.checklist ?? emptyChecklist());
    setSignerName('');
    setSignatureConfirmed(false);
    setStep(0);
    setIssues([]);
    setChanged(false);
    setLastSaved('');
  }, [id, existing, reset, organization?.name]);

  useEffect(() => { setValue('vendor', organization?.name ?? '', { shouldDirty: false }); }, [organization?.name, setValue]);

  useEffect(() => { if (issues.length) issueRef.current?.focus(); }, [issues]);

  function candidate(values = getValues()): Permit {
    const now = new Date().toISOString();
    return {
      id: id ?? '', number: '', createdAt: now, updatedAt: now, status: 'draft', history: [],
      ...existing, ...values, checklist,
    };
  }

  function showIssues(nextIssues: string[]) {
    setIssues([...new Set(nextIssues)]);
  }

  async function persistDraft() {
    if (busy) return;
    setSaving(true);
    try {
      const values = getValues();
      const saved = await saveDraft(values, checklist, id, originalUpdatedAt.current);
      originalUpdatedAt.current = saved.updatedAt;
      loadedId.current = saved.id;
      reset(values);
      setChanged(false);
      setLastSaved(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
      if (!id) runWithoutGuard(() => navigate(portalPath(`/pengajuan/${saved.id}/edit`), { replace: true }));
      toast.success('Draft tersimpan di server lokal. Anda dapat melanjutkan pengisian.');
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : 'Draft gagal disimpan. Data formulir tetap tersedia.'); }
    finally { setSaving(false); }
  }

  async function nextStep() {
    if (busy) return;
    setIssues([]);
    if (step === 0) {
      const valid = await trigger();
      if (!valid) {
        const parsed = infoSchema.safeParse(getValues());
        if (!parsed.success) showIssues(parsed.error.issues.map((issue) => issue.message));
        return;
      }
    }
    setStep((current) => Math.min(2, current + 1));
  }

  async function reviewSubmission() {
    if (busy) return;
    if (!signatureConfirmed || !signerName.trim() || signerName.trim().length > 100) { toast.error('Isi nama maksimal 100 karakter dan konfirmasi tanda tangan QR Vendor pada Review & Submit.'); return; }
    await trigger();
    const allIssues = submissionIssues(candidate());
    showIssues(allIssues);
    if (!allIssues.length) setConfirmSubmit(true);
    else toast.error('Pengajuan belum lengkap. Periksa daftar perbaikan.');
  }

  async function sendSubmission() {
    if (busy || role !== 'vendor') return;
    if (!signatureConfirmed || !signerName.trim() || signerName.trim().length > 100) { toast.error('Isi nama maksimal 100 karakter dan konfirmasi tanda tangan QR Vendor.'); return; }
    const parsed = infoSchema.safeParse(getValues());
    const allIssues = submissionIssues(candidate());
    if (!parsed.success || allIssues.length) { showIssues(allIssues); setConfirmSubmit(false); return; }
    setSaving(true);
    try {
      const saved = await saveDraft(parsed.data, checklist, id, originalUpdatedAt.current);
      originalUpdatedAt.current = saved.updatedAt;
      loadedId.current = saved.id;
      reset(parsed.data);
      setChanged(false);
      if (!id) runWithoutGuard(() => navigate(portalPath(`/pengajuan/${saved.id}/edit`), { replace: true }));
      await submitPermit(saved.id, { name: signerName, confirmed: signatureConfirmed });
      setConfirmSubmit(false);
      toast.success(existing?.status === 'revision' ? 'Revisi berhasil diajukan kembali ke Safety / Pre-Delivery Officer.' : 'Pengajuan berhasil dikirim ke Safety / Pre-Delivery Officer.');
      runWithoutGuard(() => navigate(portalPath(`/pengajuan/${saved.id}`)));
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : 'Pengajuan gagal dikirim. Draft tetap dapat dilanjutkan.'); }
    finally { setSaving(false); }
  }

  function resetForm() {
    if (busy) return;
    reset({ ...EMPTY_INFO, vendor: organization?.name ?? '', pic: account?.name ?? '', email: account?.email ?? '' });
    setSignerName('');
    setSignatureConfirmed(false);
    setChecklist(emptyChecklist());
    setChanged(true);
    setIssues([]);
    setStep(0);
    setLastSaved('');
    setConfirmReset(false);
    toast.success('Isian formulir dikosongkan. Perubahan belum disimpan ke draft.');
  }

  if (id && !existing) return <section className="panel empty-state"><h1>Pengajuan tidak ditemukan</h1><p>Pengajuan tidak tersedia atau tidak dapat diakses oleh akun ini.</p><Button asChild><Link to="/pengajuan">Kembali ke daftar pengajuan</Link></Button></section>;
  if (role !== 'vendor' || existing && !['draft', 'revision'].includes(existing.status)) return <section className="panel empty-state"><h1>Formulir tidak dapat diedit</h1><p>{role !== 'vendor' ? 'Hanya peran Pembuat / PIC Vendor yang dapat membuat atau mengedit pengajuan. Ubah peran untuk melanjutkan.' : 'Hanya pengajuan berstatus Draft atau Perlu revisi yang dapat diedit.'}</p><Button asChild variant="outline"><Link to={existing ? `/pengajuan/${existing.id}` : '/pengajuan'}>{existing ? 'Lihat detail pengajuan' : 'Kembali ke daftar pengajuan'}</Link></Button></section>;

  return <div className="stack">
    <header className="page-heading">
      <div><h1>{existing?.status === 'revision' ? 'Revisi pengajuan armada' : existing ? 'Lanjutkan draft pengajuan' : 'Pengajuan armada baru'}</h1><p className="page-description">Lengkapi informasi armada dan checklist beserta foto STNK, KIR, SIM, KTP sopir, dan KTP kernet sebelum Review &amp; Submit.</p></div>
      <Button asChild type="button" variant="outline"><Link to="/pengajuan">Daftar pengajuan</Link></Button>
    </header>
    <div className="alert text-sm">Data dan gambar disimpan di server pada komputer ini. Foto dokumen pada item checklist 27–31 dikompresi hingga 100 KB; foto item lainnya hingga 40 KB. Foto STNK, KIR, dan SIM boleh dipilih dari berkas; foto lain termasuk KTP sopir dan KTP kernet diambil lewat kamera. Simpan draft sebelum meninggalkan halaman; perubahan antar-langkah tetap tersedia selama formulir terbuka.</div>
    {existing?.status === 'revision' && <section className="alert alert-warning"><h2 className="font-semibold">Catatan revisi reviewer</h2><p className="whitespace-pre-wrap">{existing.revisionReason || 'Periksa kembali informasi, dokumen, dan hasil checklist sebelum mengajukan ulang.'}</p></section>}
    {existing?.renewalOf && <p className="alert">Pengajuan perpanjangan dari {permits.find(item => item.id === existing.renewalOf)?.number ?? existing.renewalOf}. Lengkapi ulang checklist dan foto terbaru. Permit lama tidak diperpanjang otomatis.</p>}
    <nav aria-label="Langkah pengajuan"><ol className="wizard-steps">
      {STEPS.map((title, index) => <li key={title} className={`wizard-step ${step === index ? 'active' : index < step ? 'done' : ''}`}><button type="button" disabled={busy} aria-current={step === index ? 'step' : undefined} className="flex min-h-11 w-full items-center gap-2 text-left" onClick={() => { setStep(index); setIssues([]); }}><span aria-hidden="true">{index + 1}.</span><span>{title}</span></button></li>)}
    </ol></nav>
    {issues.length > 0 && <div ref={issueRef} tabIndex={-1} className="alert alert-error" role="alert" aria-labelledby="wizard-issues"><h2 id="wizard-issues" className="font-semibold">Perbaiki {issues.length} hal sebelum melanjutkan</h2><ul className="mt-2 list-disc space-y-1 pl-5">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}
    <form noValidate onSubmit={(event) => { event.preventDefault(); if (step === 2) void reviewSubmission(); else void nextStep(); }} className="stack">
      {step === 0 && <section className="panel"><div className="panel-header"><div><h2>Informasi Armada</h2><p className="muted text-sm">Semua kolom wajib diisi. Jenis lainnya diisi jika dipilih.</p></div></div><div className="panel-body grid-2">
        <div className="field"><label htmlFor="armada-yard">Yard tujuan <span aria-hidden="true">*</span></label><select id="armada-yard" className="input" disabled={saving} aria-required="true" aria-invalid={Boolean(errors.yard)} aria-describedby={errors.yard ? 'armada-yard-error' : 'armada-yard-help'} {...register('yard')}><option value="">Pilih yard aktif</option>{info.yard && !yards.some(item => item.active && item.name === info.yard) && <option value={info.yard} disabled>{info.yard} (tidak aktif / data lama)</option>}{yards.filter(item => item.active).map(item => <option key={item.id} value={item.name}>{item.name}</option>)}</select><p className="muted text-sm" id="armada-yard-help">Daftar yard dikelola Admin melalui Akun &amp; master data.</p>{errors.yard && <p className="field-error" id="armada-yard-error">{errors.yard.message}</p>}</div>
        {([
          ['pic', 'Nama PIC', 'text', 'name'], ['vendor', 'Nama vendor / perusahaan', 'text', 'organization'], ['email', 'Email PIC', 'email', 'email'], ['phone', 'Nomor telepon PIC', 'tel', 'tel'], ['plate', 'Nomor polisi', 'text', 'off'],
        ] as const).map(([name, label, type, autoComplete]) => <div className="field" key={name}><label htmlFor={`armada-${name}`}>{label} <span aria-hidden="true">*</span></label><input id={`armada-${name}`} type={type} autoComplete={autoComplete} className="input" aria-required="true" readOnly={name === 'vendor'} aria-describedby={errors[name] ? `armada-${name}-error` : name === 'vendor' ? 'armada-vendor-help' : undefined} disabled={saving} aria-invalid={Boolean(errors[name])} {...register(name)} />{name === 'vendor' && <p id="armada-vendor-help" className="muted text-sm">Mengikuti organisasi akun yang masuk. Akses pengajuan diperiksa oleh server.</p>}{errors[name] && <p className="field-error" id={`armada-${name}-error`}>{errors[name]?.message}</p>}</div>)}
        <div className="field"><label htmlFor="armada-fleetType">Jenis armada <span aria-hidden="true">*</span></label><select id="armada-fleetType" className="input" disabled={saving} aria-required="true" aria-invalid={Boolean(errors.fleetType)} aria-describedby={errors.fleetType ? 'armada-fleetType-error' : undefined} {...register('fleetType')}><option value="">Pilih jenis armada</option>{FLEET_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select>{errors.fleetType && <p className="field-error" id="armada-fleetType-error">{errors.fleetType.message}</p>}</div>
        {isOtherType(info.fleetType) && <div className="field"><label htmlFor="armada-otherType">Jenis armada lainnya <span aria-hidden="true">*</span></label><input id="armada-otherType" className="input" disabled={saving} aria-required="true" aria-invalid={Boolean(errors.otherType)} aria-describedby={errors.otherType ? 'armada-otherType-error' : undefined} {...register('otherType')} />{errors.otherType && <p id="armada-otherType-error" className="field-error">{errors.otherType.message}</p>}</div>}
      </div></section>}
      {step === 1 && <section className="stack"><div className="panel"><div className="panel-body stack"><div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="section-title">Checklist Kelayakan</h2><strong>{readyItems} / {requiredItems} item wajib siap</strong></div><progress className="h-2 w-full accent-slate-800" value={readyItems} max={requiredItems || 1} aria-label="Kelengkapan item checklist wajib" /><p className="muted text-sm">Hijau: wajib OK. Kuning: wajib diperiksa; NOT OK atau N/A memerlukan catatan. Biru: opsional. Foto STNK, KIR, SIM, KTP sopir, dan KTP kernet wajib pada item 27–31. Jika kernet tidak ikut dalam truk, pilih N/A pada KTP kernet dan jelaskan alasannya. Foto item lain wajib diambil lewat kamera; hanya STNK, KIR, dan SIM yang boleh dipilih dari berkas. Draft boleh belum lengkap.</p><p className="text-sm">Terisi {summary.filled} / {summary.total} · OK {summary.ok} · NOT OK {summary.notOk} · N/A {summary.na}</p></div></div><ChecklistEditor value={checklist} disabled={saving} onImageBusyChange={(itemId, processing) => setChecklistImageBusy(current => ({ ...current, [itemId]: processing }))} onChange={(value) => { setChecklist(value); setChanged(true); setIssues([]); }} /></section>}
      {step === 2 && <section className="stack">
        <section className="panel"><div className="panel-header"><h2>Review & Submit</h2><Button type="button" variant="ghost" size="sm" onClick={() => setStep(0)}>Edit informasi</Button></div><div className="panel-body"><dl className="info-list grid-2">{([
          ['Yard tujuan', info.yard], ['PIC', info.pic], ['Vendor', info.vendor], ['Email', info.email], ['Telepon', info.phone], ['Jenis armada', isOtherType(info.fleetType) ? info.otherType : info.fleetType], ['Nomor polisi', info.plate],
        ] as const).map(([label, value]) => <div key={label} className="min-w-0"><dt className="muted text-sm">{label}</dt><dd className="break-words font-medium">{value || 'Belum diisi'}</dd></div>)}</dl></div></section>
        <section className="panel"><div className="panel-header"><h2>Ringkasan kelayakan</h2><Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>Edit checklist</Button></div><div className="panel-body stack"><p><strong>{readyItems} / {requiredItems}</strong> item wajib siap. Terisi {summary.filled} / {summary.total}; OK {summary.ok}, NOT OK {summary.notOk}, N/A {summary.na}.</p><ul className="space-y-2">{CHECKLIST.filter((item) => item.document).map((item) => <li key={item.id} className="break-words"><strong>{item.document} (item {item.id})</strong>: {checklist[item.id]?.image?.name || (crewAbsent(item, checklist[item.id]) ? 'N/A: kernet tidak ada' : 'Belum dilampirkan')}{checklist[item.id]?.image && <span className="muted"> (terunggah)</span>}</li>)}</ul>{findings.length ? <div><h3 className="font-semibold">Temuan & pengecualian ({findings.length})</h3><ul className="mt-2 space-y-3">{findings.map((item) => <li key={item.id}><p><strong>{item.id}. {item.title}</strong>: {checklist[item.id].condition}</p><p className="muted whitespace-pre-wrap text-sm">{checklist[item.id].note || 'Belum ada catatan.'}</p></li>)}</ul></div> : <p className="muted">Belum ada temuan NOT OK atau N/A pada checklist yang diisi.</p>}<p className="alert text-sm">Dengan mengajukan, Anda menyatakan data sesuai kondisi armada. Pengajuan akan dikunci untuk proses review dan dapat diedit kembali jika reviewer meminta revisi.</p></div></section>
        <section className="panel"><div className="panel-body"><SignatureInput role="Vendor" name={signerName} onNameChange={setSignerName} confirmed={signatureConfirmed} onConfirmChange={setSignatureConfirmed} disabled={busy}/></div></section>
      </section>}
      <footer className="wizard-actions flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={persistDraft}>{saving ? 'Menyimpan...' : 'Simpan draft'}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmReset(true)}>Reset formulir</Button></div>
        <div className="flex flex-wrap gap-2">{step > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => { setStep((current) => current - 1); setIssues([]); }}>Sebelumnya</Button>}<Button type="submit" disabled={busy}>{processingImages ? 'Memproses gambar...' : step === 2 ? existing?.status === 'revision' ? 'Ajukan ulang' : 'Ajukan pemeriksaan' : 'Lanjutkan'}</Button></div>
      </footer>
      <p className="muted text-sm" role="status">{unsaved ? 'Ada perubahan yang belum disimpan.' : lastSaved ? `Draft terakhir disimpan pukul ${lastSaved}.` : existing ? 'Draft dimuat dari server lokal.' : 'Belum ada draft tersimpan untuk formulir ini.'}</p>
    </form>
    <Dialog open={confirmReset} onOpenChange={setConfirmReset}><DialogContent><DialogHeader><DialogTitle>Kosongkan seluruh formulir?</DialogTitle><DialogDescription>Informasi armada, dokumen, dan checklist di formulir akan dikosongkan. Draft tersimpan tidak berubah sampai Anda menyimpan kembali.</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" onClick={() => setConfirmReset(false)}>Batal</Button><Button type="button" variant="destructive" disabled={busy} onClick={resetForm}>Ya, kosongkan formulir</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={confirmSubmit} onOpenChange={(open) => { if (!saving) setConfirmSubmit(open); }}><DialogContent><DialogHeader><DialogTitle>{existing?.status === 'revision' ? 'Ajukan ulang revisi?' : 'Kirim pengajuan untuk pemeriksaan?'}</DialogTitle><DialogDescription>Armada {info.plate} akan masuk antrean bersama Safety / Pre-Delivery. Salah satu petugas memeriksa satu checklist dan memberi keputusan akhir. Pengiriman disimpan di server lokal. Setelah dikirim, formulir terkunci sampai ada permintaan revisi.</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmSubmit(false)}>Periksa kembali</Button><Button type="button" disabled={busy} onClick={sendSubmission}>{saving ? 'Mengirim...' : 'Ya, ajukan sekarang'}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
