import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, type DirectoryAccount } from './core';
import { lockDataDirectory } from './index';

export async function bootstrapAdmin(dataDir: string, input: { email: string; name: string; password: string }): Promise<DirectoryAccount> {
  const unlock = await lockDataDirectory(dataDir);
  let store: Store | undefined;
  try {
    store = new Store(dataDir);
    return store.createAdmin(input);
  } finally {
    store?.close();
    await unlock();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const email = process.env.ARMADA_ADMIN_EMAIL || '';
    const name = process.env.ARMADA_ADMIN_NAME || 'Administrator Armada';
    const password = process.env.ARMADA_ADMIN_PASSWORD || '';
    const account = await bootstrapAdmin(process.env.ARMADA_DATA_DIR || './data', { email, name, password });
    console.log(`Admin lokal dibuat: ${account.email}. Jalankan npm run dev, lalu masuk dengan kredensial yang Anda tetapkan.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
