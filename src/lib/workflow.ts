import { z } from 'zod';
import { CHECKLIST } from '../data/checklist';
import type { CheckResult, ChecklistDefinition, NumberConfig, Permit, Review, UploadedDocument } from '../types';
export const infoSchema = z.object({ yard: z.string().trim().min(1, 'Area yard wajib diisi.'), pic: z.string().trim().min(1, 'Nama PIC wajib diisi.'), vendor: z.string().trim().min(1, 'Nama vendor wajib diisi.'), email: z.string().trim().email('Email tidak valid.'), phone: z.string().trim().regex(/^[+\d][\d\s()-]{7,19}$/, 'Telepon harus 8-20 karakter angka.'), fleetType: z.enum(['Lowbed', 'Trailer', 'Dolly', 'Lainnya'], { errorMap: () => ({ message: 'Pilih tipe armada yang tersedia.' }) }), otherType: z.string(), plate: z.string().trim().min(3, 'Plat nomor wajib diisi.') }).superRefine((value, context) => { if (value.fleetType === 'Lainnya' && !value.otherType.trim()) context.addIssue({ code: 'custom', path: ['otherType'], message: 'Tipe armada lainnya wajib diisi.' }); });
function imagePresent(image?: UploadedDocument): boolean {
  return Boolean(image && (image.demo || /^data:image\/(jpeg|png|webp);base64,/.test(image.dataUrl) || (image.id && image.dataUrl === `/api/photos/${image.id}`)));
}
// A document item asks for evidence about a person or vehicle that may not exist. N/A on such an item
// claims that absence instead of supplying a photo, so the explanation becomes the only evidence.
export function crewAbsent(item: ChecklistDefinition, value?: CheckResult): boolean {
  return Boolean(item.naMeansAbsent && value?.condition === 'N/A');
}
export function itemIssues(item: ChecklistDefinition, value?: CheckResult): string[] {
  const issues: string[] = [];
  if (item.document && !crewAbsent(item, value) && !imagePresent(value?.image)) issues.push(`#${item.id} ${item.title}: foto ${item.document} wajib dilengkapi pada checklist kelayakan.`);
  if (item.priority === 'green' && value?.condition !== 'OK') issues.push(`#${item.id} ${item.title}: wajib OK.`);
  if (item.priority === 'yellow') {
    if (!value?.condition) issues.push(`#${item.id} ${item.title}: pilih kondisi.`);
    else if (value.condition !== 'OK' && !value.note.trim()) issues.push(`#${item.id} ${item.title}: alasan wajib diisi.`);
  }
  return issues;
}
export function submissionIssues(permit: Permit): string[] {
  const result = infoSchema.safeParse(permit);
  const issues = result.success ? [] : result.error.issues.map(issue => issue.message);
  for (const item of CHECKLIST) issues.push(...itemIssues(item, permit.checklist[item.id]));
  return issues;
}
export function checklistReadiness(checklist: Permit['checklist']) {
  const required = CHECKLIST.filter(item => item.priority !== 'blue');
  return { required: required.length, ready: required.filter(item => !itemIssues(item, checklist[item.id]).length).length };
}
export function reviewIssues(permit: Permit, review: Review): string[] {
  const issues = submissionIssues(permit);
  if (!permit.vendorSignature?.name.trim()) issues.push('Tanda tangan Vendor belum tercatat. Minta revisi agar Vendor mengajukan ulang dengan tanda tangan.');
  if (!review.name.trim()) issues.push('Nama reviewer wajib diisi.');
  for (const item of CHECKLIST) {
    if (item.priority === 'blue') continue;
    const result = review.items[item.id];
    if (!result?.checked) issues.push(`#${item.id} ${item.title}: cross-check belum dikonfirmasi.`);
    if (item.priority === 'green' && result?.condition !== 'OK') issues.push(`#${item.id} ${item.title}: hasil reviewer wajib OK.`);
    if (item.priority === 'yellow') {
      if (!result?.condition) issues.push(`#${item.id}: hasil reviewer belum diisi.`);
      // N/A on a crew document only holds when the Vendor reported the same absence; the reviewer
      // cannot declare a person missing who was never reported as absent.
      if (item.naMeansAbsent && result?.condition === 'N/A' && permit.checklist[item.id]?.condition !== 'N/A') issues.push(`#${item.id} ${item.title}: N/A reviewer hanya sah bila Vendor menyatakan kernet tidak ada.`);
      const exception = result?.condition !== 'OK' || permit.checklist[item.id]?.condition !== 'OK';
      if (exception && (!result?.exceptionAccepted || !result.note.trim())) issues.push(`#${item.id} ${item.title}: pengecualian memerlukan catatan dan persetujuan reviewer.`);
    }
  }
  return issues;
}
export function checklistSummary(checklist: Permit['checklist']) {
  const values = CHECKLIST.map(item => checklist[item.id]?.condition || '');
  return { total: CHECKLIST.length, filled: values.filter(Boolean).length, ok: values.filter(value => value === 'OK').length, notOk: values.filter(value => value === 'NOT OK').length, na: values.filter(value => value === 'N/A').length };
}
export function formatDate(iso: string): string { return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)); }
export function buildPermitNumber(config: NumberConfig, code: string, year: number): string {
  if (!config.codes.includes(code)) throw new Error('Pilih kode surat dari konfigurasi.');
  if (!config.pattern.includes('[KODE]') || !config.pattern.includes('[TAHUN]')) throw new Error('Pola wajib memuat [KODE] dan [TAHUN].');
  return config.pattern.replaceAll('[KODE]', code).replaceAll('[TAHUN]', String(year));
}
