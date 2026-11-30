export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const method = (options.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD'].includes(method)) headers.set('X-Armada-Request', '1');
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error('Server lokal tidak dapat dihubungi. Pastikan npm run dev atau npm start masih berjalan, lalu coba lagi.');
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event('armada:unauthorized'));
    const message = result && typeof result === 'object' && 'message' in result && typeof result.message === 'string'
      ? result.message : `Permintaan gagal (${response.status}). Coba muat ulang data.`;
    throw new ApiError(message, response.status);
  }
  if (result === null) throw new Error('Respons server lokal tidak valid. Pastikan frontend terhubung ke API Armada.');
  return result as T;
}
