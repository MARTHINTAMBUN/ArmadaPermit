export type Role = 'vendor' | 'safety' | 'admin';
export type Status = 'draft' | 'submitted' | 'safety_review' | 'revision' | 'rejected' | 'issued';
export type Condition = '' | 'OK' | 'NOT OK' | 'N/A';
export type Priority = 'green' | 'yellow' | 'blue';
export interface ChecklistDefinition { id: number; group: string; title: string; priority: Priority; method: string; reference?: string; document?: 'STNK' | 'KIR' | 'SIM' | 'KTP Sopir' | 'KTP Kernet'; naMeansAbsent?: boolean }
export interface CheckResult { condition: Condition; note: string; image?: UploadedDocument }
export interface ReviewItem extends CheckResult { checked: boolean; exceptionAccepted: boolean }
export interface Signature { name: string; date: string }
export interface SignatureConsent { name: string; confirmed: boolean }
export interface Review { name: string; date: string; note: string; items: Record<number, ReviewItem>; signature?: Signature }
export interface UploadedDocument { id?: string; name: string; dataUrl: string; size: number; demo?: boolean }
export interface ArmadaInfo { yard: string; pic: string; vendor: string; email: string; phone: string; fleetType: string; otherType: string; plate: string }
export interface AuditEntry { id: string; date: string; actor: string; role: string; action: string; note: string }
export interface UTEntry { recordedAt: string; recordedBy: string; note: string }
export type UTDecisionStatus = 'allowed' | 'returned';
export interface UTDecision { status: UTDecisionStatus; note: string; recordedAt: string; recordedBy: string }
export interface UTDecisionInput { status: UTDecisionStatus; note: string }
export interface Permit extends ArmadaInfo { id: string; organizationId?: string; renewalOf?: string; revokedAt?: string; revocationReason?: string; revokedBy?: string; utEntry?: UTEntry; utDecision?: UTDecision; number: string; createdAt: string; updatedAt: string; status: Status; checklist: Record<number, CheckResult>; safety?: Review; vendorSignature?: Signature; history: AuditEntry[]; revisionReason?: string; permitNumber?: string; permitCode?: string; issuedAt?: string }
export interface NumberConfig { pattern: string; codes: string[] }
export const ROLE_LABELS: Record<Role, string> = { admin: 'Administrator', vendor: 'Pembuat / PIC Vendor', safety: 'Safety / Pre-Delivery Officer' };
export const STATUS_LABELS: Record<Status, string> = { draft: 'Draft', submitted: 'Diajukan', safety_review: 'Review Safety / Pre-Delivery', revision: 'Perlu revisi', rejected: 'Ditolak', issued: 'Permit terbit' };
