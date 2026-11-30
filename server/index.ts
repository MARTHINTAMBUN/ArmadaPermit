import { randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import sharp from 'sharp';
import { HttpError, SESSION_COOKIE, Store, badRequest, forbidden, notFound, requireAccount, unauthorized, type DirectoryAccount } from './core';
import { registerPermitRoutes } from './permits';
import { z } from 'zod';

const DEFAULT_ORIGIN = 'http://127.0.0.1:5173';
const SESSION_MAX_AGE = 12 * 60 * 60;
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_PHOTO_BYTES = 100 * 1024;
const MAX_PHOTO_PIXELS = 25_000_000;
const MAX_READ_IDS = 5000;
const PUBLIC_ROUTES = ['/api/health', '/api/session', '/api/login', '/api/verify'];

export interface AppOptions {
  dataDir: string;
  origin?: string;
  logger?: boolean;
  production?: boolean;
}

export interface App {
  app: FastifyInstance;
  store: Store;
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** HttpOnly SameSite=Strict session cookie; Secure follows the configured https origin. */
export function sessionCookie(value: string, origin: string, maxAgeSeconds: number): string {
  const parts = [`${SESSION_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (maxAgeSeconds === 0) parts.push('Max-Age=0');
  else parts.push(`Max-Age=${maxAgeSeconds}`);
  if (origin.startsWith('https://')) parts.push('Secure');
  return parts.join('; ');
}

export async function createApp(options: AppOptions): Promise<App> {
  const store = new Store(options.dataDir);
  const origin = (options.origin ?? DEFAULT_ORIGIN).replace(/\/+$/, '');
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: false,
  });
  app.decorate('store', store);

  await app.register(rateLimit, { global: false, max: 30, timeWindow: '1 minute' });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4, parts: 6 } });

  app.addHook('onClose', async () => { store.close(); });

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  // Reject cross-site writes before any route runs, then resolve the cookie session.
  app.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.url.startsWith('/api/')) return;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      if (request.headers['x-armada-request'] !== '1') throw forbidden('Permintaan wajib menyertakan header X-Armada-Request: 1.');
      const supplied = request.headers.origin;
      if (supplied !== undefined && !constantTimeEquals(supplied.replace(/\/+$/, ''), origin)) throw forbidden('Origin permintaan tidak diizinkan.');
    }
    if (PUBLIC_ROUTES.some(prefix => request.url === prefix || request.url.startsWith(`${prefix}/`))) return;
    const token = request.cookies[SESSION_COOKIE];
    const account = token ? store.sessionAccount(token) : undefined;
    if (!account) {
      if (token) reply.header('Set-Cookie', sessionCookie('', origin, 0));
      throw unauthorized();
    }
    request.account = account;
    request.sessionToken = token;
  });

  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const explicit = error instanceof HttpError ? error.status : 0;
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 0;
    const code = explicit || (statusCode >= 400 && statusCode < 600 ? statusCode : 500);
    if (code >= 500) request.log.error(error);
    const message = code >= 500 ? 'Terjadi kesalahan server lokal. Periksa log server untuk detail.' : error instanceof Error && error.message ? error.message : 'Permintaan tidak dapat diproses.';
    reply.code(code).send({ message });
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/session', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    const account = token ? store.sessionAccount(token) : undefined;
    if (token && !account) reply.header('Set-Cookie', sessionCookie('', origin, 0));
    return { account: account ?? null };
  });
  app.post('/api/login', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const parsed = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) }).strict().safeParse(request.body);
    if (!parsed.success) throw badRequest('Isi email dan kata sandi yang valid.');
    const account = store.authenticate(parsed.data.email, parsed.data.password);
    if (!account) throw unauthorized('Email atau kata sandi tidak sesuai.');
    const previous = request.cookies[SESSION_COOKIE];
    if (previous) store.deleteSession(previous);
    const session = store.createSession(account.id);
    reply.header('Set-Cookie', sessionCookie(session.token, origin, SESSION_MAX_AGE));
    return { account };
  });
  app.post('/api/logout', async (request, reply) => {
    if (request.sessionToken) store.deleteSession(request.sessionToken);
    reply.header('Set-Cookie', sessionCookie('', origin, 0));
    return { ok: true };
  });

  function directoryFor(account: DirectoryAccount) {
    const directory = store.getDirectory();
    if (account.role === 'admin') return directory;
    return {
      accounts: directory.accounts.filter(item => item.id === account.id),
      organizations: account.role === 'vendor' ? directory.organizations.filter(item => item.id === account.organizationId) : directory.organizations,
      yards: directory.yards,
    };
  }
  app.get('/api/directory', async request => directoryFor(requireAccount(request)));
  app.post('/api/directory/action', async request => {
    const actor = requireAccount(request);
    const parsed = z.object({
      action: z.enum(['addAccount', 'updateAccount', 'setAccountActive', 'addOrganization', 'updateOrganization', 'setOrganizationActive', 'addYard', 'updateYard', 'setYardActive']),
      id: z.string().min(1).max(160).optional(), input: z.unknown().optional(), name: z.string().max(120).optional(), active: z.boolean().optional(),
    }).strict().safeParse(request.body);
    if (!parsed.success) throw badRequest('Permintaan direktori tidak valid.');
    store.transaction(() => {
      store.applyDirectoryAction(parsed.data.action, actor, parsed.data);
      store.appendAudit({ id: randomUUID(), date: new Date().toISOString(), actor: actor.name, role: actor.role, action: parsed.data.action, note: parsed.data.id ?? parsed.data.name ?? '' }, actor.id, null);
    });
    return directoryFor(actor);
  });

  app.get('/api/notifications/read', async request => ({ ids: store.getReadNotifications(requireAccount(request).id) }));
  app.put('/api/notifications/read', async request => {
    const account = requireAccount(request);
    const parsed = z.object({ ids: z.array(z.string().min(1).max(512)).max(MAX_READ_IDS) }).strict().safeParse(request.body);
    if (!parsed.success) throw badRequest('Status baca notifikasi tidak valid atau terlalu banyak.');
    const ids = store.transaction(() => {
      const merged = [...new Set([...store.getReadNotifications(account.id), ...parsed.data.ids])].slice(-MAX_READ_IDS);
      store.setReadNotifications(account.id, merged);
      return merged;
    });
    return { ids };
  });

  app.post('/api/photos', async request => {
    const account = requireAccount(request);
    if (account.role !== 'vendor' && account.role !== 'safety') throw forbidden('Hanya Vendor atau Safety yang dapat mengunggah foto.');
    let input: Buffer | undefined;
    let name = '';
    let mime = '';
    for await (const part of request.parts()) {
      if (part.type !== 'file' || part.fieldname !== 'file' || input) throw badRequest('Unggah tepat satu berkas foto pada field file.');
      name = part.filename.replaceAll('\\', '/').split('/').at(-1)?.slice(0, 240) || 'foto.jpg';
      mime = part.mimetype;
      input = await part.toBuffer();
    }
    if (!input?.length || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw badRequest('Gunakan foto JPEG, PNG, atau WEBP yang tidak kosong.');
    let output: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: MAX_PHOTO_PIXELS, animated: false, failOn: 'warning' });
      const metadata = await image.metadata();
      const expected = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
      if (metadata.format !== expected || !metadata.width || !metadata.height || (metadata.pages ?? 1) > 1) throw badRequest('Isi berkas tidak sesuai format foto.');
      output = await image.rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer();
      for (let attempt = 0; output.length > MAX_PHOTO_BYTES && attempt < 5; attempt += 1) {
        output = await sharp(output).resize({ width: 1100 - attempt * 150, height: 1100 - attempt * 150, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 65 - attempt * 8 }).toBuffer();
      }
      if (output.length > MAX_PHOTO_BYTES) throw badRequest('Foto belum dapat diperkecil hingga 100 KB. Pilih foto beresolusi lebih rendah.');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw badRequest('Foto rusak, terlalu besar dimensinya, atau tidak dapat dibuka.');
    }
    const id = randomUUID();
    const path = join(store.dataDir, 'photos', `${id}.jpg`);
    await writeFile(path, output, { flag: 'wx', mode: 0o600 });
    try { store.insertPhoto({ id, ownerId: account.id, size: output.length, name }); }
    catch (error) { await unlink(path); throw error; }
    return { id, name, dataUrl: `/api/photos/${id}`, size: output.length };
  });
  app.get<{ Params: { id: string } }>('/api/photos/:id', async (request, reply) => {
    const account = requireAccount(request);
    if (!z.string().uuid().safeParse(request.params.id).success) throw notFound('Foto tidak ditemukan.');
    const photo = store.getPhoto(request.params.id);
    if (!photo) throw notFound('Foto tidak ditemukan.');
    if (photo.permitId) {
      const permit = store.getPermit(photo.permitId);
      if (!permit || (account.role === 'vendor' && permit.organizationId !== account.organizationId)) throw notFound('Foto tidak ditemukan.');
    } else if (photo.ownerId !== account.id) throw notFound('Foto tidak ditemukan.');
    const bytes = await readFile(join(store.dataDir, 'photos', `${photo.id}.jpg`));
    return reply.header('X-Content-Type-Options', 'nosniff').type('image/jpeg').send(bytes);
  });

  registerPermitRoutes(app, store, requireAccount);
  if (options.production) {
    const root = resolve('dist');
    if (!existsSync(join(root, 'index.html'))) { await app.close(); throw new Error('Build frontend belum ada. Jalankan npm run build terlebih dahulu.'); }
    await app.register(fastifyStatic, { root });
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ message: 'Endpoint API tidak ditemukan.' });
      if (request.method !== 'GET' && request.method !== 'HEAD') return reply.code(405).send({ message: 'Metode tidak didukung.' });
      return reply.sendFile('index.html');
    });
  }
  return { app, store };
}

export async function lockDataDirectory(dataDir: string): Promise<() => Promise<void>> {
  const path = `${resolve(dataDir)}.lock`;
  await mkdir(resolve(dataDir, '..'), { recursive: true, mode: 0o700 });
  try { await writeFile(path, JSON.stringify({ pid: process.pid }), { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Direktori data sedang dipakai atau lock tertinggal. Hentikan proses lama; hapus lock hanya bila prosesnya sudah tidak berjalan.');
    throw error;
  }
  return async () => { await unlink(path); };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dataDir = process.env.ARMADA_DATA_DIR || './data';
  let unlock: (() => Promise<void>) | undefined;
  let running: FastifyInstance | undefined;
  try {
    unlock = await lockDataDirectory(dataDir);
    const { app, store } = await createApp({ dataDir, origin: process.env.ARMADA_ORIGIN, production: process.argv.includes('--production'), logger: true });
    running = app;
    const port = Number(process.env.PORT || 3001);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT harus 1–65535.');
    const address = await app.listen({ host: process.env.HOST || '127.0.0.1', port });
    console.log(`ARMADA lokal: ${address}`);
    if (!store.hasActiveAdmin()) console.log('Belum ada admin. Hentikan server lalu isi ARMADA_ADMIN_EMAIL/NAME/PASSWORD pada .env dan jalankan npm run bootstrap.');
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      await app.close();
      await unlock?.();
      if (process.connected) process.disconnect();
    };
    process.on('SIGINT', () => { void stop(); });
    process.on('SIGTERM', () => { void stop(); });
    process.on('message', message => { if (message === 'shutdown') void stop(); });
    process.on('disconnect', () => { void stop(); });
  } catch (error) {
    if (running) await running.close();
    await unlock?.();
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
