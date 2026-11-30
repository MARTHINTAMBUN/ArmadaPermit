import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyRequest } from 'fastify';
import type { AuditEntry, NumberConfig, Permit, Role } from '../src/types';

export interface DirectoryAccount {
  id: string;
  email: string;
  name: string;
  role: Role;
  organizationId?: string;
  active: boolean;
}
export interface Organization { id: string; name: string; active: boolean }
export interface Yard { id: string; name: string; active: boolean }
export interface DirectorySnapshot { accounts: DirectoryAccount[]; organizations: Organization[]; yards: Yard[] }
export interface AccountInput { name: string; email: string; role: Role; organizationId?: string; password?: string }

export const SESSION_COOKIE = 'armada_session';
export const SCHEMA_VERSION = 1;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_CONFIG: NumberConfig = { pattern: 'PERMIT ARM/0.1/[KODE]/[TAHUN]/[URUT]', codes: ['CKG', 'JBK', 'SKP'] };

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}
export const badRequest = (message: string) => new HttpError(400, message);
export const unauthorized = (message = 'Sesi tidak valid atau telah berakhir. Masuk kembali.') => new HttpError(401, message);
export const forbidden = (message = 'Akun ini tidak berhak melakukan tindakan tersebut.') => new HttpError(403, message);
export const notFound = (message = 'Data tidak ditemukan.') => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

function derive(password: string, salt: Buffer): Buffer {
  return scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${derive(password, salt).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  let expected: Buffer;
  try { expected = Buffer.from(hash, 'hex'); } catch { return false; }
  if (expected.length !== 64) return false;
  return timingSafeEqual(derive(password, Buffer.from(salt, 'hex')), expected);
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSessionToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

// Column layout is shared with server/maintenance.ts backup/restore/purge.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, payload TEXT NOT NULL, password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS yards (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS permits (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  permit_number TEXT UNIQUE,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES accounts(id),
  permit_id TEXT REFERENCES permits(id) DEFERRABLE INITIALLY DEFERRED,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_permit ON photos(permit_id);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  note TEXT NOT NULL,
  permit_id TEXT
);
CREATE TABLE IF NOT EXISTS notification_reads (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, payload TEXT NOT NULL);
`;

/** Durable synchronous store backed by node:sqlite. One connection, no background work. */
export class Store {
  readonly db: DatabaseSync;
  readonly dataDir: string;
  private depth = 0;

  constructor(dataDir: string) {
    this.dataDir = resolve(dataDir);
    mkdirSync(join(this.dataDir, 'photos'), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(this.dataDir, 'armada.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version !== 0 && version !== SCHEMA_VERSION) {
      this.db.close();
      throw new Error(`Versi skema database ${version} tidak didukung aplikasi ini (mendukung ${SCHEMA_VERSION}).`);
    }
    if (version === 0) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(SCHEMA);
        this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        this.db.close();
        throw error;
      }
    }
    if (!this.db.prepare('SELECT 1 AS present FROM config WHERE id = 1').get()) {
      this.db.prepare('INSERT INTO config (id, payload) VALUES (1, ?)').run(JSON.stringify(DEFAULT_CONFIG));
    }
  }

  close(): void {
    this.db.close();
  }

  /** BEGIN IMMEDIATE / COMMIT / ROLLBACK. Nested calls join the outer transaction. */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth += 1;
      try { return fn(); } finally { this.depth -= 1; }
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.depth = 1;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* a failed BEGIN has nothing to roll back */ }
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  getDirectory(): DirectorySnapshot {
    const read = <T,>(table: string): T[] => (this.db.prepare(`SELECT payload FROM ${table} ORDER BY rowid`).all() as { payload: string }[])
      .map(row => JSON.parse(row.payload) as T);
    return {
      accounts: read<DirectoryAccount>('accounts'),
      organizations: read<Organization>('organizations'),
      yards: read<Yard>('yards'),
    };
  }

  findAccount(id: string): DirectoryAccount | undefined {
    const row = this.db.prepare('SELECT payload FROM accounts WHERE id = ?').get(id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as DirectoryAccount : undefined;
  }

  hasActiveAdmin(): boolean {
    return this.getDirectory().accounts.some(account => account.role === 'admin' && account.active);
  }

  private findAccountByEmail(email: string): DirectoryAccount | undefined {
    const target = normalizeEmail(email);
    return this.getDirectory().accounts.find(account => normalizeEmail(account.email) === target);
  }

  private insertAccount(account: DirectoryAccount, password: string): void {
    this.db.prepare('INSERT INTO accounts (id, payload, password_hash) VALUES (?, ?, ?)').run(account.id, JSON.stringify(account), hashPassword(password));
  }

  private saveAccount(account: DirectoryAccount): void {
    this.db.prepare('UPDATE accounts SET payload = ? WHERE id = ?').run(JSON.stringify(account), account.id);
  }

  private setPassword(accountId: string, password: string): void {
    this.db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(hashPassword(password), accountId);
  }

  /** One-off explicit admin creation. Refuses to overwrite anything already present. */
  createAdmin(input: { email: string; name: string; password: string }): DirectoryAccount {
    return this.transaction(() => {
      const directory = this.getDirectory();
      if (directory.accounts.some(account => account.role === 'admin' && account.active)) {
        throw conflict('Admin aktif sudah ada. Bootstrap tidak menimpa akun atau kata sandi yang ada.');
      }
      if (directory.accounts.some(account => normalizeEmail(account.email) === normalizeEmail(input.email))) {
        throw conflict('Email sudah terdaftar.');
      }
      validatePassword(input.password);
      const fields = validateAccountInput({ ...input, role: 'admin' }, directory, undefined, true);
      const account: DirectoryAccount = { ...fields, role: 'admin', id: randomUUID(), active: true };
      this.insertAccount(account, input.password);
      return account;
    });
  }


  applyDirectoryAction(action: string, actor: DirectoryAccount, body: Record<string, unknown>): void {
    if (actor.role !== 'admin') throw forbidden('Hanya akun admin aktif yang dapat mengubah direktori.');
    this.transaction(() => {
      const directory = this.getDirectory();
      switch (action) {
        case 'addAccount': {
          const input = parseAccountInput(body.input, true);
          const account: DirectoryAccount = { ...validateAccountInput(input, directory, undefined, true), id: randomUUID(), active: true };
          this.insertAccount(account, input.password!);
          return;
        }
        case 'updateAccount': {
          const old = requireAccountRow(directory, optionalId(body.id));
          const input = parseAccountInput(body.input, false);
          const next: DirectoryAccount = { ...old, ...validateAccountInput(input, directory, old.id) };
          protectAccount(directory, old, next, actor.id);
          if (input.password) {
            validatePassword(input.password);
            this.setPassword(old.id, input.password);
            this.revokeSessions(old.id);
          }
          if (old.role !== next.role || old.organizationId !== next.organizationId) this.revokeSessions(old.id);
          this.saveAccount(next);
          return;
        }
        case 'setAccountActive': {
          const old = requireAccountRow(directory, optionalId(body.id));
          const active = requireBoolean(body.active);
          if (active && old.role === 'vendor' && !directory.organizations.some(org => org.id === old.organizationId && org.active)) {
            throw badRequest('Aktifkan organisasi vendor sebelum mengaktifkan akun.');
          }
          const next: DirectoryAccount = { ...old, active };
          protectAccount(directory, old, next, actor.id);
          this.saveAccount(next);
          if (!active) this.revokeSessions(old.id);
          return;
        }
        case 'addOrganization':
        case 'addYard': {
          const table = namedTable(action);
          const record = { id: randomUUID(), name: validateName(body.name, directory[table]), active: true };
          this.db.prepare(`INSERT INTO ${table} (id, payload) VALUES (?, ?)`).run(record.id, JSON.stringify(record));
          return;
        }
        case 'updateOrganization':
        case 'updateYard': {
          const table = namedTable(action);
          const old = requireNamedRow(directory[table], optionalId(body.id));
          this.db.prepare(`UPDATE ${table} SET payload = ? WHERE id = ?`).run(JSON.stringify({ ...old, name: validateName(body.name, directory[table], old.id) }), old.id);
          return;
        }
        case 'setOrganizationActive':
        case 'setYardActive': {
          const table = namedTable(action);
          const old = requireNamedRow(directory[table], optionalId(body.id));
          const record = { ...old, active: requireBoolean(body.active) };
          this.db.prepare(`UPDATE ${table} SET payload = ? WHERE id = ?`).run(JSON.stringify(record), old.id);
          // A vendor account cannot act while its organization is inactive.
          if (table === 'organizations' && !record.active) {
            for (const account of directory.accounts) if (account.organizationId === old.id) this.revokeSessions(account.id);
          }
          return;
        }
        default:
          throw badRequest('Aksi direktori tidak dikenal.');
      }
    });
  }

  // ---------- sessions ----------

  authenticate(email: string, password: string): DirectoryAccount | undefined {
    const account = this.findAccountByEmail(email);
    if (!account) return undefined;
    const row = this.db.prepare('SELECT password_hash FROM accounts WHERE id = ?').get(account.id) as { password_hash: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) return undefined;
    return this.usableAccount(account.id);
  }

  createSession(accountId: string): { token: string; expiresAt: string } {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
    const { token, hash } = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    this.db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(hash, accountId, expiresAt);
    return { token, expiresAt };
  }

  sessionAccount(token: string): DirectoryAccount | undefined {
    if (!token) return undefined;
    const hash = hashToken(token);
    const row = this.db.prepare('SELECT account_id, expires_at FROM sessions WHERE token_hash = ?').get(hash) as { account_id: string; expires_at: string } | undefined;
    if (!row) return undefined;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return undefined;
    }
    return this.usableAccount(row.account_id);
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  revokeSessions(accountId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
  }

  /** Session lookup re-checks account and vendor-organization state on every request. */
  private usableAccount(id: string): DirectoryAccount | undefined {
    const directory = this.getDirectory();
    const account = directory.accounts.find(item => item.id === id);
    if (!account || !account.active) return undefined;
    if (account.role === 'vendor' && !directory.organizations.some(org => org.id === account.organizationId && org.active)) return undefined;
    return account;
  }

  getConfig(): NumberConfig {
    const row = this.db.prepare('SELECT payload FROM config WHERE id=1').get();
    if (!row) throw new Error('Konfigurasi database lokal tidak ditemukan.');
    return JSON.parse(String(row.payload)) as NumberConfig;
  }

  setConfig(config: NumberConfig): void {
    this.db.prepare('UPDATE config SET payload=? WHERE id=1').run(JSON.stringify(config));
  }

  getPermits(): Permit[] {
    return this.db.prepare('SELECT payload FROM permits ORDER BY updated_at DESC').all().map(row => JSON.parse(String(row.payload)) as Permit);
  }

  getPermit(id: string): Permit | undefined {
    const row = this.db.prepare('SELECT payload FROM permits WHERE id=?').get(id);
    return row ? JSON.parse(String(row.payload)) as Permit : undefined;
  }

  savePermit(permit: Permit): void {
    this.db.prepare(`INSERT INTO permits(id,organization_id,permit_number,payload,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET organization_id=excluded.organization_id,permit_number=excluded.permit_number,payload=excluded.payload,updated_at=excluded.updated_at`)
      .run(permit.id, permit.organizationId ?? null, permit.permitNumber ?? null, JSON.stringify(permit), permit.updatedAt);
  }

  appendAudit(entry: AuditEntry, actorId: string, permitId: string | null): void {
    this.db.prepare('INSERT INTO audit(id,date,actor_id,actor,role,action,note,permit_id) VALUES(?,?,?,?,?,?,?,?)')
      .run(entry.id, entry.date, actorId, entry.actor, entry.role, entry.action, entry.note, permitId);
  }

  getReadNotifications(accountId: string): string[] {
    const row = this.db.prepare('SELECT payload FROM notification_reads WHERE account_id=?').get(accountId);
    return row ? JSON.parse(String(row.payload)) as string[] : [];
  }

  setReadNotifications(accountId: string, ids: string[]): void {
    this.db.prepare('INSERT INTO notification_reads(account_id,payload) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET payload=excluded.payload')
      .run(accountId, JSON.stringify(ids));
  }

  getPhoto(id: string): { id: string; ownerId: string; permitId: string | null; size: number; name: string } | undefined {
    const row = this.db.prepare('SELECT id,owner_id,permit_id,size,name FROM photos WHERE id=?').get(id);
    return row ? { id: String(row.id), ownerId: String(row.owner_id), permitId: row.permit_id === null ? null : String(row.permit_id), size: Number(row.size), name: String(row.name) } : undefined;
  }

  insertPhoto(photo: { id: string; ownerId: string; size: number; name: string }): void {
    this.db.prepare('INSERT INTO photos(id,owner_id,permit_id,size,created_at,name) VALUES(?,?,NULL,?,?,?)')
      .run(photo.id, photo.ownerId, photo.size, new Date().toISOString(), photo.name);
  }
}

const normalizeEmail = (value: string) => value.trim().toLowerCase();
const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');

export function validatePassword(password: string): void {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw badRequest('Kata sandi wajib 12–128 karakter.');
}

function validateName(value: unknown, rows: { id: string; name: string }[], id?: string): string {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!clean || clean.length > 120) throw badRequest('Nama wajib diisi, maksimal 120 karakter.');
  if (rows.some(row => row.id !== id && normalizeName(row.name) === normalizeName(clean))) throw conflict('Nama sudah digunakan, termasuk oleh data nonaktif.');
  return clean;
}

function validateAccountInput(input: AccountInput, directory: DirectorySnapshot, id?: string, requirePassword = false): Omit<DirectoryAccount, 'id' | 'active'> {
  const name = validateName(input.name, directory.accounts, id);
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw badRequest('Format email tidak valid (maksimal 254 karakter).');
  if (directory.accounts.some(account => account.id !== id && normalizeEmail(account.email) === email)) throw conflict('Email sudah digunakan, termasuk oleh akun nonaktif.');
  if (!['admin', 'safety', 'vendor'].includes(input.role)) throw badRequest('Pilih peran akun yang tersedia.');
  let organizationId: string | undefined;
  if (input.role === 'vendor') {
    const organization = directory.organizations.find(item => item.id === input.organizationId);
    if (!organization) throw badRequest('Pilih organisasi vendor yang terdaftar.');
    const old = directory.accounts.find(item => item.id === id);
    if (!organization.active && old?.organizationId !== organization.id) throw badRequest('Organisasi vendor nonaktif tidak dapat menerima akun baru.');
    organizationId = organization.id;
  }
  if (requirePassword) validatePassword(input.password ?? '');
  return { name, email, role: input.role, organizationId };
}

function protectAccount(directory: DirectorySnapshot, old: DirectoryAccount, next: DirectoryAccount, actorId: string): void {
  if (old.id === actorId && (!next.active || old.role !== next.role || old.organizationId !== next.organizationId)) throw badRequest('Anda tidak dapat menonaktifkan atau mengubah peran/organisasi akun sendiri.');
  if (old.active && old.role === 'admin' && (!next.active || next.role !== 'admin') && directory.accounts.filter(item => item.active && item.role === 'admin').length <= 1) throw badRequest('Admin aktif terakhir tidak dapat dinonaktifkan atau diubah perannya.');
}

function parseAccountInput(value: unknown, requirePassword: boolean): AccountInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('Data akun tidak valid.');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => !['name', 'email', 'role', 'organizationId', 'password'].includes(key))) throw badRequest('Field akun tidak dikenal.');
  if (typeof record.name !== 'string' || typeof record.email !== 'string' || !['admin', 'safety', 'vendor'].includes(String(record.role))) throw badRequest('Data akun tidak lengkap atau peran tidak valid.');
  if (record.password !== undefined && typeof record.password !== 'string') throw badRequest('Kata sandi tidak valid.');
  const password = typeof record.password === 'string' && record.password ? record.password : undefined;
  if (requirePassword) validatePassword(password ?? '');
  return { name: record.name, email: record.email, role: record.role as Role, organizationId: typeof record.organizationId === 'string' && record.organizationId ? record.organizationId : undefined, password };
}

function optionalId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 160) throw badRequest('ID data wajib disertakan.');
  return value;
}
function requireBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw badRequest('Nilai aktif wajib berupa boolean.');
  return value;
}
function namedTable(action: string): 'organizations' | 'yards' {
  return action.endsWith('Organization') || action === 'setOrganizationActive' ? 'organizations' : 'yards';
}
function requireAccountRow(directory: DirectorySnapshot, id: string): DirectoryAccount {
  const account = directory.accounts.find(item => item.id === id);
  if (!account) throw notFound('Akun tidak ditemukan.');
  return account;
}
function requireNamedRow(rows: (Organization | Yard)[], id: string): Organization | Yard {
  const row = rows.find(item => item.id === id);
  if (!row) throw notFound('Data direktori tidak ditemukan.');
  return row;
}

declare module 'fastify' {
  interface FastifyRequest {
    account?: DirectoryAccount;
    sessionToken?: string;
  }
}
export function requireAccount(request: FastifyRequest): DirectoryAccount {
  if (!request.account) throw unauthorized();
  return request.account;
}
