import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/index';
import { bootstrapAdmin } from '../../server/bootstrap';

export const TEST_PASSWORD = 'Local-React-test-password-915!';

export async function localServer() {
  const root = await mkdtemp(join(tmpdir(), 'armada-react-'));
  const origin = window.location.origin;
  await bootstrapAdmin(root, { email: 'admin@react.test', name: 'Admin pengujian', password: TEST_PASSWORD });
  const { app, store } = await createApp({ dataDir: root, origin, logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('HTTP test server did not listen.');
  const base = `http://127.0.0.1:${address.port}`;
  const nativeFetch = globalThis.fetch;
  let cookie = '';
  // jsdom has no HTTP cookie jar. This adapter supplies browser transport, not fake API responses.
  globalThis.fetch = async (input, options = {}) => {
    const headers = new Headers(options.headers);
    headers.set('Origin', origin);
    if (cookie) headers.set('Cookie', cookie);
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const response = await nativeFetch(new URL(path, base), { ...options, headers });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) cookie = cookies.map(value => value.split(';')[0]).join('; ');
    return response;
  };
  return {
    store,
    async close() {
      globalThis.fetch = nativeFetch;
      await app.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
