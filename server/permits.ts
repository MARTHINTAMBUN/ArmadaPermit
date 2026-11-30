import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CHECKLIST, emptyChecklist } from '../src/data/checklist';
import { buildPermitNumber, reviewIssues, submissionIssues } from '../src/lib/workflow';
import { visiblePermits } from '../src/lib/permitAccess';
import { recordUTDecision, recordUTEntry } from '../src/lib/fleetOperation';
import { permitValidity } from '../src/lib/validity';
import type { AuditEntry, NumberConfig, Permit, Review, Role, UploadedDocument } from '../src/types';
import { HttpError, type DirectoryAccount, type Store } from './core';

const MAX_NAME = 200;
const photoUrl = (id: string) => `/api/photos/${id}`;

/** A document is canonical only when it references a stored photo by its exact API URL. */
function canonicalPhotoId(image: UploadedDocument | undefined): string | null {
  if (!image || image.demo || !image.id) return null;
  return image.dataUrl === photoUrl(image.id) ? image.id : null;
}

interface PhotoRow { id: string; owner_id: string; permit_id: string | null; size: number; name: string }

/**
 * Validates every checklist/review attachment, binds it to this permit and rewrites metadata from
 * the stored photo row. Runs inside the caller's transaction; rejects demo and inline images.
 */
function bindAttachments(store: Store, permit: Permit, account: DirectoryAccount, review?: Review | null): { checklist: Permit['checklist']; safety?: Review | null } {
  const select = store.db.prepare('SELECT id, owner_id, permit_id, size, name FROM photos WHERE id = ?');
  const bind = store.db.prepare('UPDATE photos SET permit_id = ? WHERE id = ? AND (permit_id IS NULL OR permit_id = ?)');
  const canonical = new Map<string, UploadedDocument>();
  const resolve = (value: { image?: UploadedDocument }): void => {
    if (!value.image) return;
    const id = canonicalPhotoId(value.image);
    if (!id) throw new HttpError(400, 'Lampiran wajib berupa foto yang diunggah ke server lokal. Unggah ulang foto tersebut sebelum menyimpan.');
    if (canonical.has(id)) return;
    const row = select.get(id) as PhotoRow | undefined;
    if (!row || row.size <= 0) throw new HttpError(400, 'Foto lampiran tidak ditemukan di server lokal. Unggah ulang foto.');
    const reusable = row.permit_id === permit.id || (row.permit_id === null && row.owner_id === account.id);
    if (!reusable) throw new HttpError(403, 'Foto lampiran bukan milik pengajuan atau akun ini.');
    const bound = bind.run(permit.id, id, permit.id);
    if (Number(bound.changes) !== 1) throw new HttpError(409, 'Foto lampiran telah dipakai pengajuan lain. Unggah ulang foto.');
    canonical.set(id, { id, name: row.name, dataUrl: photoUrl(id), size: row.size });
  };
  for (const item of CHECKLIST) {
    resolve(permit.checklist[item.id] ?? {});
    if (review?.items[item.id]) resolve(review.items[item.id]);
  }
  if (!canonical.size) return { checklist: permit.checklist, safety: review };
  const rewrite = <T extends { image?: UploadedDocument }>(value: T): T => {
    const id = canonicalPhotoId(value.image);
    return id ? { ...value, image: canonical.get(id) } : value;
  };
  const checklist = Object.fromEntries(Object.entries(permit.checklist).map(([key, value]) => [key, rewrite(value)])) as Permit['checklist'];
  const safety = review ? { ...review, items: Object.fromEntries(Object.entries(review.items).map(([key, value]) => [key, rewrite(value)])) } : review;
  return { checklist, safety };
}

const photoRef = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(255),
  dataUrl: z.string().max(4096),
  size: z.number().int().nonnegative().max(102400),
  demo: z.boolean().optional(),
}).strict();
const checkRef = z.object({ condition: z.enum(['', 'OK', 'NOT OK', 'N/A']), note: z.string().max(20000), image: photoRef.optional() }).strict();
const checklistKeys = CHECKLIST.map(item => String(item.id));
const checklistSchema = z.record(checkRef).superRefine((value, context) => {
  const keys = Object.keys(value);
  if (keys.length !== checklistKeys.length || keys.some(key => !checklistKeys.includes(key))) {
    context.addIssue({ code: 'custom', message: 'Data checklist tidak lengkap atau berisi ID yang tidak dikenal.' });
  }
});
const reviewItemSchema = checkRef.extend({ checked: z.boolean(), exceptionAccepted: z.boolean() }).strict();
const reviewSchema = z.object({
  name: z.string().max(MAX_NAME),
  date: z.string().max(64).optional(),
  note: z.string().max(20000),
  items: z.record(reviewItemSchema),
  signature: z.object({ name: z.string().max(MAX_NAME), date: z.string().max(64) }).strict().optional(),
}).strict().superRefine((value, context) => {
  if (Object.keys(value.items).some(key => !checklistKeys.includes(key))) context.addIssue({ code: 'custom', message: 'ID pemeriksaan tidak dikenal.' });
});
/** Drafts may be incomplete; field rules are re-applied by submissionIssues on submit. */
const draftInfoSchema = z.object({
  yard: z.string().trim().max(120),
  pic: z.string().trim().max(120),
  vendor: z.string().trim().max(120),
  email: z.string().trim().max(254),
  phone: z.string().trim().max(80),
  fleetType: z.string().trim().max(120),
  otherType: z.string().max(200),
  plate: z.string().trim().max(80),
}).strict();
const consentSchema = z.object({ name: z.string().max(MAX_NAME), confirmed: z.boolean() }).strict();
const configSchema = z.object({ pattern: z.string().max(500), codes: z.array(z.string().max(32)).max(1000) }).strict();
const actionSchema = z.object({
  action: z.enum(['saveDraft', 'submitPermit', 'startReview', 'decide', 'renewPermit', 'revokePermit', 'confirmUTEntry', 'decideUTOperation', 'setConfig']),
  id: z.string().min(1).max(160).optional(),
  info: draftInfoSchema.optional(),
  checklist: checklistSchema.optional(),
  expectedUpdatedAt: z.string().max(64).optional(),
  signature: consentSchema.optional(),
  decision: z.enum(['approve', 'revision', 'reject']).optional(),
  review: reviewSchema.optional(),
  code: z.string().max(32).optional(),
  reason: z.string().max(4000).optional(),
  note: z.string().max(4000).optional(),
  input: z.object({ status: z.enum(['allowed', 'returned']), note: z.string().max(4000) }).strict().optional(),
  config: configSchema.optional(),
}).strict();
type ActionBody = z.infer<typeof actionSchema>;


function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, `${label}: ${result.error.issues[0]?.message ?? 'data tidak valid.'}`);
  return result.data;
}

/** Versions must strictly advance so two mutations in one millisecond stay distinguishable. */
function stamp(previous?: string): string {
  const now = Date.now();
  const prior = previous ? Date.parse(previous) : Number.NaN;
  return new Date(Number.isFinite(prior) ? Math.max(now, prior + 1) : now).toISOString();
}

function requireVersion(permit: Permit, expected?: string) {
  if (!expected) throw new HttpError(400, 'Versi data terakhir wajib dikirim (expectedUpdatedAt).');
  if (expected !== permit.updatedAt) throw new HttpError(409, 'Pengajuan telah berubah sejak halaman ini dibuka. Salin catatan Anda, lalu muat ulang untuk memeriksa data terbaru. Perubahan belum disimpan.');
}

function requireRole(account: DirectoryAccount, role: Role) {
  if (account.role !== role) throw new HttpError(403, 'Akun ini tidak berhak melakukan tindakan tersebut pada portal ini.');
}

function requireId(body: ActionBody): string {
  if (!body.id) throw new HttpError(400, 'ID pengajuan wajib dikirim.');
  return body.id;
}

function scopedPermit(store: Store, account: DirectoryAccount, id: string): Permit {
  const permit = store.getPermit(id);
  if (!permit || !visiblePermits([permit], account).length) throw new HttpError(404, 'Pengajuan tidak ditemukan atau bukan milik organisasi Anda.');
  return permit;
}

function activeOrganization(store: Store, account: DirectoryAccount) {
  const organization = store.getDirectory().organizations.find(item => item.id === account.organizationId);
  if (!organization || !organization.active) throw new HttpError(400, 'Organisasi vendor tidak aktif atau belum ditetapkan.');
  return organization;
}

function nextPermitNumber(permits: Permit[]): string {
  const max = permits.reduce((highest, item) => Math.max(highest, Number(item.number.split('-').at(-1)) || 0), 128);
  return `ARM-${new Date().getFullYear()}-${String(max + 1).padStart(4, '0')}`;
}

function auditEntry(account: DirectoryAccount, action: string, note: string, date: string): AuditEntry {
  return { id: crypto.randomUUID(), date, actor: account.name, role: account.role, action, note };
}

function save(store: Store, account: DirectoryAccount, permit: Permit, entry: AuditEntry): Permit {
  store.savePermit(permit);
  store.appendAudit(entry, account.id, permit.id);
  return permit;
}

type Snapshot = { permits: Permit[]; config: NumberConfig; permit?: Permit };

function snapshotFor(store: Store, account: DirectoryAccount, permit?: Permit): Snapshot {
  const permits = visiblePermits(store.getPermits(), account);
  return { permits, config: store.getConfig(), ...(permit && permits.some(item => item.id === permit.id) ? { permit } : {}) };
}

function validatedConfig(body: ActionBody): NumberConfig {
  const config = parse(configSchema, body.config, 'Konfigurasi nomor');
  const pattern = config.pattern.trim();
  const codes = config.codes.map(code => code.trim());
  if (!pattern.includes('[KODE]') || !pattern.includes('[TAHUN]') || !codes.length || codes.some(code => !/^[A-Z0-9-]{2,12}$/.test(code)) || new Set(codes).size !== codes.length) {
    throw new HttpError(400, 'Pola harus memuat [KODE]/[TAHUN] dan kode unik 2-12 karakter huruf kapital/angka/tanda hubung.');
  }
  return { pattern, codes };
}

interface ActionContext { store: Store; account: DirectoryAccount; body: ActionBody }

function saveDraft({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'vendor');
  return store.transaction(() => {
    const organization = activeOrganization(store, account);
    const info = parse(draftInfoSchema, body.info, 'Data armada');
    const checklist = parse(checklistSchema, body.checklist, 'Checklist') as Permit['checklist'];
    const existing = body.id ? scopedPermit(store, account, body.id) : undefined;
    if (existing) {
      requireVersion(existing, body.expectedUpdatedAt);
      if (!['draft', 'revision'].includes(existing.status)) throw new HttpError(400, 'Hanya draft atau pengajuan revisi yang dapat diubah.');
    }
    const now = stamp(existing?.updatedAt);
    const entry = auditEntry(account, existing ? 'Draft disimpan' : 'Draft dibuat', '', now);
    const draft: Permit = {
      ...info,
      vendor: organization.name,
      organizationId: organization.id,
      renewalOf: existing?.renewalOf,
      id: existing?.id ?? crypto.randomUUID(),
      number: existing?.number ?? nextPermitNumber(store.getPermits()),
      status: existing?.status ?? 'draft',
      checklist,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      history: [...(existing?.history ?? []), entry],
      revisionReason: existing?.revisionReason,
    };
    const bound = bindAttachments(store, draft, account);
    const saved = save(store, account, { ...draft, checklist: bound.checklist }, entry);
    return snapshotFor(store, account, saved);
  });
}

function submitPermit({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'vendor');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    if (!['draft', 'revision'].includes(current.status)) throw new HttpError(400, 'Pengajuan sudah dikirim atau telah selesai.');
    const signature = parse(consentSchema, body.signature, 'Tanda tangan Vendor');
    const signerName = signature.name.trim();
    if (!signature.confirmed || !signerName || signerName.length > 100) {
      throw new HttpError(400, 'Isi nama (maksimal 100 karakter) dan konfirmasi tanda tangan QR Vendor sebelum mengirim.');
    }
    const issues = submissionIssues(current);
    if (issues.length) throw new HttpError(400, issues.join('\n'));
    if (!store.getDirectory().yards.some(item => item.active && item.name === current.yard)) {
      throw new HttpError(400, 'Pilih yard aktif dari master data sebelum mengajukan.');
    }
    const now = stamp(current.updatedAt);
    const entry = auditEntry(account, 'Pengajuan dikirim', `Ditandatangani Vendor: ${signerName}. Menunggu pemeriksaan Safety / Pre-Delivery Officer.`, now);
    const bound = bindAttachments(store, current, account);
    const permit: Permit = {
      ...current,
      checklist: bound.checklist,
      status: 'submitted',
      vendorSignature: { name: signerName, date: now },
      safety: undefined,
      revisionReason: undefined,
      updatedAt: now,
      history: [...current.history, entry],
    };
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function startReview({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'safety');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    if (current.status !== 'submitted') throw new HttpError(400, 'Hanya pengajuan baru dikirim yang dapat mulai direview.');
    const now = stamp(current.updatedAt);
    const entry = auditEntry(account, 'Review Safety / Pre-Delivery dimulai', '', now);
    const permit: Permit = { ...current, status: 'safety_review', updatedAt: now, history: [...current.history, entry] };
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function decide({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'safety');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    if (current.status !== 'safety_review') throw new HttpError(400, 'Pengajuan tidak berada dalam pemeriksaan Safety / Pre-Delivery.');
    if (!body.decision) throw new HttpError(400, 'Keputusan pemeriksaan wajib dikirim.');
    const review = parse(reviewSchema, body.review, 'Hasil pemeriksaan') as Review;
    const reviewerName = account.name.trim();
    if (!reviewerName || reviewerName.length > 100) throw new HttpError(400, 'Nama akun pemeriksa wajib diisi, maksimal 100 karakter.');
    if (body.decision !== 'approve' && !review.note.trim()) throw new HttpError(400, 'Alasan revisi atau penolakan wajib diisi.');
    const now = stamp(current.updatedAt);
    const savedReview: Review = { items: review.items, name: reviewerName, note: review.note.trim(), date: now };
    const bound = bindAttachments(store, current, account, savedReview);
    if (body.decision === 'approve') {
      const signature = parse(consentSchema, body.signature, 'Tanda tangan Safety / Pre-Delivery');
      if (!signature.confirmed || signature.name.trim() !== reviewerName) {
        throw new HttpError(400, 'Konfirmasi tanda tangan QR Safety / Pre-Delivery dengan identitas akun aktif sebelum menyetujui.');
      }
      const config = store.getConfig();
      const code = body.code?.trim() ?? '';
      if (!code || !config.codes.includes(code)) throw new HttpError(400, 'Pilih kode surat dari konfigurasi sebelum menyetujui dan menerbitkan.');
      const issues = reviewIssues({ ...current, checklist: bound.checklist }, savedReview);
      if (issues.length) throw new HttpError(400, issues.join('\n'));
      // Sequence and duplicate check run in this IMMEDIATE transaction, so concurrent approvals cannot collide.
      const year = new Date(now).getFullYear();
      const permits = store.getPermits();
      const sequence = permits.filter(item => item.permitCode === code && item.issuedAt?.startsWith(String(year))).length + 1;
      const permitNumber = buildPermitNumber(config, code, year).replaceAll('[URUT]', String(sequence).padStart(3, '0'));
      if (permits.some(item => item.permitNumber === permitNumber)) {
        throw new HttpError(409, 'Nomor surat sudah digunakan. Tambahkan [URUT] pada konfigurasi pola atau pilih kode lain.');
      }
      const entry = auditEntry(account, 'Disetujui & permit diterbitkan', `${permitNumber}. Checklist Safety / Pre-Delivery disetujui oleh ${reviewerName}. ${savedReview.note}`, now);
      const permit: Permit = {
        ...current,
        checklist: bound.checklist,
        status: 'issued',
        safety: { ...(bound.safety ?? savedReview), signature: { name: reviewerName, date: now } },
        permitCode: code,
        permitNumber,
        issuedAt: now,
        revisionReason: undefined,
        updatedAt: now,
        history: [...current.history, entry],
      };
      return snapshotFor(store, account, save(store, account, permit, entry));
    }
    const revision = body.decision === 'revision';
    const entry = auditEntry(account, revision ? 'Revisi diminta' : 'Pengajuan ditolak', `${reviewerName}: ${savedReview.note}`, now);
    const permit: Permit = {
      ...current,
      checklist: bound.checklist,
      status: revision ? 'revision' : 'rejected',
      safety: revision ? undefined : (bound.safety ?? savedReview),
      vendorSignature: revision ? undefined : current.vendorSignature,
      revisionReason: revision ? savedReview.note : undefined,
      updatedAt: now,
      history: [...current.history, entry],
    };
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function renewPermit({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'vendor');
  return store.transaction(() => {
    const previous = scopedPermit(store, account, requireId(body));
    requireVersion(previous, body.expectedUpdatedAt);
    if (previous.status !== 'issued') throw new HttpError(400, 'Perpanjangan hanya dapat dibuat dari permit yang sudah terbit.');
    const permits = store.getPermits();
    if (permits.some(item => item.renewalOf === previous.id && ['draft', 'revision', 'submitted', 'safety_review'].includes(item.status))) {
      throw new HttpError(409, 'Masih ada pengajuan perpanjangan aktif. Lanjutkan pengajuan tersebut dari daftar.');
    }
    const organization = activeOrganization(store, account);
    const now = stamp();
    const entry = auditEntry(account, 'Perpanjangan dibuat', `Pengajuan baru dari ${previous.number}. Checklist, foto, dan tanda tangan wajib dilengkapi kembali; permit lama tidak diperpanjang otomatis.`, now);
    const draft: Permit = {
      id: crypto.randomUUID(),
      number: nextPermitNumber(permits),
      organizationId: organization.id,
      renewalOf: previous.id,
      status: 'draft',
      yard: previous.yard, pic: previous.pic, vendor: organization.name, email: previous.email, phone: previous.phone,
      plate: previous.plate, fleetType: previous.fleetType, otherType: previous.otherType,
      checklist: emptyChecklist(), history: [entry], createdAt: now, updatedAt: now,
    };
    return snapshotFor(store, account, save(store, account, draft, entry));
  });
}

function revokePermit({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'safety');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    if (current.status !== 'issued' || current.revokedAt) throw new HttpError(400, 'Hanya permit terbit yang belum dicabut dapat dicabut.');
    const note = (body.reason ?? '').trim();
    if (note.length < 10 || note.length > 1000) throw new HttpError(400, 'Alasan pencabutan harus 10–1000 karakter.');
    const now = stamp(current.updatedAt);
    const entry = auditEntry(account, 'Permit dicabut', note, now);
    const permit: Permit = {
      ...current,
      revokedAt: now,
      revocationReason: note,
      revokedBy: account.name,
      updatedAt: now,
      history: [...current.history, entry],
    };
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function confirmUTEntry({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'safety');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    const now = stamp(current.updatedAt);
    let permit: Permit;
    try { permit = recordUTEntry(current, body.note ?? '', auditEntry(account, 'Armada masuk UT dikonfirmasi', '', now)); }
    catch (error) { if (error instanceof Error) throw new HttpError(400, error.message); throw error; }
    const entry = permit.history[permit.history.length - 1];
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function decideUTOperation({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'safety');
  return store.transaction(() => {
    const current = scopedPermit(store, account, requireId(body));
    requireVersion(current, body.expectedUpdatedAt);
    const input = parse(z.object({ status: z.enum(['allowed', 'returned']), note: z.string().max(4000) }).strict(), body.input, 'Keputusan operasional UT');
    const now = stamp(current.updatedAt);
    let permit: Permit;
    try { permit = recordUTDecision(current, input, auditEntry(account, 'Keputusan operasional UT dicatat', '', now)); }
    catch (error) { if (error instanceof Error) throw new HttpError(400, error.message); throw error; }
    const entry = permit.history[permit.history.length - 1];
    return snapshotFor(store, account, save(store, account, permit, entry));
  });
}

function setConfig({ store, account, body }: ActionContext): Snapshot {
  requireRole(account, 'admin');
  const config = validatedConfig(body);
  return store.transaction(() => {
    store.setConfig(config);
    return snapshotFor(store, account);
  });
}

const ACTIONS: Record<ActionBody['action'], (context: ActionContext) => Snapshot> = {
  saveDraft, submitPermit, startReview, decide, renewPermit, revokePermit, confirmUTEntry, decideUTOperation, setConfig,
};

export function registerPermitRoutes(app: FastifyInstance, store: Store, requireAccount: (request: FastifyRequest) => DirectoryAccount): void {
  app.get('/api/permits', async request => {
    const account = requireAccount(request);
    return snapshotFor(store, account);
  });

  app.post('/api/permits/action', async (request, reply) => {
    const account = requireAccount(request);
    const body = parse(actionSchema, request.body, 'Permintaan') as ActionBody;
    reply.code(200);
    return ACTIONS[body.action]({ store, account, body });
  });

  app.get('/api/verify/:id', async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().min(1).max(160) }), request.params, 'ID permit');
    const permit = store.getPermit(id);
    if (!permit) throw new HttpError(404, 'Permit tidak ditemukan.');
    reply.code(200);
    return verification(permit);
  });
}

/** Minimal public proof of issuance: no personal data, documents, checklist, or audit trail. */
function verification(permit: Permit) {
  const validity = permitValidity(permit);
  return {
    number: permit.permitNumber ?? null,
    status: permit.status,
    plate: permit.plate,
    issuedAt: permit.issuedAt ?? null,
    revokedAt: permit.revokedAt ?? null,
    valid: validity.state === 'active' || validity.state === 'expiring',
    validUntil: validity.validUntil,
    validity: validity.state,
    notice: 'Status ringkas ini bukan tanda tangan elektronik tersertifikasi. Verifikasi resmi tetap melalui Safety / Pre-Delivery.',
  };
}