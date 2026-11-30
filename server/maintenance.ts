import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Permit } from '../src/types';
import { permitValidity } from '../src/lib/validity';

const manifestSchema = z.object({
  version: z.literal(1),
  createdAt: z.string().datetime(),
  databaseSha256: z.string().regex(/^[a-f0-9]{64}$/),
  photos: z.array(z.object({ id: z.string().uuid(), size: z.number().int().nonnegative().max(102400), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).max(1000000),
}).strict();

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

function requireStopped(dataDir: string) {
  if (existsSync(`${resolve(dataDir)}.lock`)) throw new Error('Hentikan server sebelum restore atau purge. Lock direktori data masih ada; jangan hapus lock jika proses server masih berjalan.');
}

async function lockDataDirectory(dataDir: string): Promise<string> {
  const path = `${resolve(dataDir)}.lock`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify({ pid: process.pid, operation: 'maintenance' }), { flag: 'wx', mode: 0o600 });
  return path;
}

async function requireRegularFile(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Bukan berkas biasa: ${path}`);
}

export async function createBackup(dataDir: string, destination: string) {
  const source = resolve(dataDir);
  const target = resolve(destination);
  if (target === source || target.startsWith(`${source}/`) || target.startsWith(`${source}\\`)) throw new Error('Simpan backup di luar direktori data aplikasi.');
  await requireRegularFile(join(source, 'armada.sqlite'));
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await mkdir(target, { mode: 0o700 });
  try {
    const db = new DatabaseSync(join(source, 'armada.sqlite'), { readOnly: true });
    try { await backup(db, join(target, 'armada.sqlite')); }
    finally { db.close(); }
    const snapshot = new DatabaseSync(join(target, 'armada.sqlite'));
    let photos: { id: string; size: number }[];
    try {
      snapshot.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;');
      photos = snapshot.prepare('SELECT id, size FROM photos ORDER BY id').all() as { id: string; size: number }[];
    } finally { snapshot.close(); }
    await mkdir(join(target, 'photos'), { mode: 0o700 });
    const manifestPhotos: z.infer<typeof manifestSchema>['photos'] = [];
    for (const photo of photos) {
      z.string().uuid().parse(photo.id);
      const original = join(source, 'photos', `${photo.id}.jpg`);
      await requireRegularFile(original);
      const copied = join(target, 'photos', `${photo.id}.jpg`);
      await copyFile(original, copied);
      const stat = await lstat(copied);
      if (stat.size !== photo.size) throw new Error(`Ukuran foto ${photo.id} tidak cocok dengan database; backup dibatalkan.`);
      manifestPhotos.push({ ...photo, sha256: await hashFile(copied) });
    }
    const manifest = manifestSchema.parse({ version: 1, createdAt: new Date().toISOString(), databaseSha256: await hashFile(join(target, 'armada.sqlite')), photos: manifestPhotos });
    await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600, flag: 'wx' });
    return { destination: target, photos: photos.length, createdAt: manifest.createdAt };
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
}

export async function restoreBackup(sourceDir: string, dataDir: string, replace = false) {
  const source = resolve(sourceDir);
  const target = resolve(dataDir);
  if (source === target || source.startsWith(`${target}/`) || source.startsWith(`${target}\\`)) throw new Error('Sumber backup tidak boleh berada di direktori data yang dipulihkan.');
  requireStopped(target);
  if (existsSync(target) && (await readdir(target)).length && !replace) throw new Error('Direktori data tidak kosong. Gunakan --replace hanya setelah membuat backup data sekarang.');
  const manifestPath = join(source, 'manifest.json');
  await requireRegularFile(manifestPath);
  if ((await lstat(manifestPath)).size > 32 * 1024 * 1024) throw new Error('Manifest backup terlalu besar.');
  const manifest = manifestSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  if (new Set(manifest.photos.map(photo => photo.id)).size !== manifest.photos.length) throw new Error('Manifest berisi ID foto duplikat.');
  await requireRegularFile(join(source, 'armada.sqlite'));
  if (await hashFile(join(source, 'armada.sqlite')) !== manifest.databaseSha256) throw new Error('Checksum database tidak cocok.');
  const db = new DatabaseSync(join(source, 'armada.sqlite'), { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    if (integrity?.integrity_check !== 'ok') throw new Error('Integritas database backup gagal.');
    if (db.prepare('PRAGMA user_version').get()?.user_version !== 1) throw new Error('Versi skema backup tidak didukung.');
    const rows = db.prepare('SELECT id,size FROM photos ORDER BY id').all() as { id: string; size: number }[];
    const expected = new Map(manifest.photos.map(photo => [photo.id, photo.size]));
    if (rows.length !== expected.size || rows.some(row => expected.get(row.id) !== row.size)) throw new Error('Daftar foto database tidak cocok dengan manifest.');
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Referensi database backup tidak valid.');
  } finally { db.close(); }
  const stage = `${target}.restore-${randomUUID()}`;
  await mkdir(join(stage, 'photos'), { recursive: true, mode: 0o700 });
  let previous: string | undefined;
  try {
    await copyFile(join(source, 'armada.sqlite'), join(stage, 'armada.sqlite'));
    for (const photo of manifest.photos) {
      const original = join(source, 'photos', `${photo.id}.jpg`);
      await requireRegularFile(original);
      const file = join(stage, 'photos', `${photo.id}.jpg`);
      await copyFile(original, file);
      if ((await lstat(file)).size !== photo.size || await hashFile(file) !== photo.sha256) throw new Error(`Checksum foto ${photo.id} tidak cocok.`);
    }
    if (await hashFile(join(stage, 'armada.sqlite')) !== manifest.databaseSha256) throw new Error('Database berubah selama penyalinan backup.');
    const restored = new DatabaseSync(join(stage, 'armada.sqlite'));
    try { restored.exec('DELETE FROM sessions;'); }
    finally { restored.close(); }
    const lock = await lockDataDirectory(target);
    try {
      if (existsSync(target) && (await readdir(target)).length && !replace) throw new Error('Direktori data tidak kosong. Gunakan --replace hanya setelah membuat backup data sekarang.');
      if (existsSync(target)) {
        previous = `${target}.before-restore-${randomUUID()}`;
        await rename(target, previous);
      }
      try { await rename(stage, target); }
      catch (error) { if (previous) await rename(previous, target); throw error; }
      return { destination: target, photos: manifest.photos.length, previousData: previous ?? null };
    } finally { await unlink(lock); }
  } finally { if (existsSync(stage)) await rm(stage, { recursive: true, force: true }); }
}

export async function purgePhotos(dataDir: string, before: Date, includeBound = false) {
  const target = resolve(dataDir);
  requireStopped(target);
  if (!Number.isFinite(before.getTime()) || before.getTime() > Date.now() - 24 * 60 * 60 * 1000) throw new Error('Batas purge harus minimal 24 jam yang lalu.');
  await requireRegularFile(join(target, 'armada.sqlite'));
  const lock = await lockDataDirectory(target);
  try {
  const db = new DatabaseSync(join(target, 'armada.sqlite'));
  const removed: string[] = [];
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;');
    const photos = db.prepare('SELECT id,permit_id FROM photos WHERE created_at < ?').all(before.toISOString()) as { id: string; permit_id: string | null }[];
    for (const photo of photos) {
      z.string().uuid().parse(photo.id);
      if (photo.permit_id && !includeBound) continue;
      if (photo.permit_id) {
        const row = db.prepare('SELECT payload FROM permits WHERE id=?').get(photo.permit_id);
        if (!row) throw new Error('Referensi permit foto rusak.');
        const permit = JSON.parse(String(row.payload)) as Permit;
        const validity = permitValidity(permit);
        if (permit.status !== 'rejected' && !(permit.status === 'issued' && (validity.state === 'expired' || validity.state === 'revoked'))) continue;
        if (new Date(permit.updatedAt).getTime() > Date.now() - 365 * 24 * 60 * 60 * 1000) continue;
        for (const result of [...Object.values(permit.checklist), ...Object.values(permit.safety?.items ?? {})]) {
          if (result.image?.id === photo.id) delete result.image;
        }
        const entry = { id: randomUUID(), date: new Date().toISOString(), actor: 'Pemeliharaan server', role: 'system', action: 'Foto dihapus sesuai retensi', note: `Lampiran ${photo.id} dihapus melalui purge eksplisit setelah permit selesai lebih dari 365 hari.` };
        permit.history.push(entry);
        permit.updatedAt = entry.date;
        db.prepare('UPDATE permits SET payload=?,updated_at=? WHERE id=?').run(JSON.stringify(permit), permit.updatedAt, permit.id);
        db.prepare('INSERT INTO audit(id,date,actor_id,actor,role,action,note,permit_id) VALUES(?,?,?,?,?,?,?,?)').run(entry.id, entry.date, 'maintenance', entry.actor, entry.role, entry.action, entry.note, permit.id);
      }
      db.prepare('DELETE FROM photos WHERE id=?').run(photo.id);
      removed.push(photo.id);
    }
    db.exec('COMMIT;');
  } catch (error) {
    try { db.exec('ROLLBACK;'); } catch { /* A failed BEGIN has no transaction to roll back. */ }
    throw error;
  } finally { db.close(); }
  const failed: string[] = [];
  for (const id of removed) {
    try { await unlink(join(target, 'photos', `${id}.jpg`)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed.push(id); }
  }
  if (failed.length) throw new Error(`Referensi foto sudah dihapus, tetapi berkas privat masih perlu dihapus manual: ${failed.join(', ')}`);
  return { deletedPhotos: removed.length };
  } finally { await unlink(lock); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, location, ...flags] = process.argv.slice(2);
  const dataDir = process.env.ARMADA_DATA_DIR || './data';
  try {
    let result: unknown;
    if (command === 'backup' && location) result = await createBackup(dataDir, location);
    else if (command === 'restore' && location) result = await restoreBackup(location, dataDir, flags.includes('--replace'));
    else if (command === 'purge' && location === '--confirm') {
      const index = flags.indexOf('--before');
      const before = index >= 0 ? new Date(flags[index + 1]) : new Date(Date.now() - 24 * 60 * 60 * 1000);
      result = await purgePhotos(dataDir, before, flags.includes('--include-bound'));
    } else throw new Error('Gunakan backup <folder-baru>, restore <folder-backup> [--replace], atau purge --confirm [--before ISO] [--include-bound].');
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Pemeliharaan gagal.');
    process.exitCode = 1;
  }
}
