import { enqueue, isOfflineError } from './offline';

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: { field: string; message: string }[], public details?: any) { super(message); }
}

const TOKEN_KEY = 'cmms_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function request<T>(method: string, url: string, body?: unknown, opts: { offlineQueue?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res: Response;
  try {
    res = await fetch(`/api${url}`, { method, headers, body: payload });
  } catch (e) {
    // Sem rede: operações marcadas podem ser enfileiradas para sincronização posterior
    if (opts.offlineQueue && method !== 'GET' && !(body instanceof FormData)) {
      await enqueue({ method, url, body, label: opts.offlineQueue });
      throw new ApiError(0, 'Sem conexão: registro salvo localmente e será sincronizado automaticamente.', undefined, { queued: true });
    }
    throw new ApiError(0, 'Sem conexão com o servidor. Verifique a rede.');
  }
  if (res.status === 401 && token && !url.startsWith('/auth/login')) { setToken(null); onUnauthorized?.(); }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.error ? data.error : `Erro ${res.status}`;
    throw new ApiError(res.status, msg, data?.fields, data?.details);
  }
  return data as T;
}

export const api = {
  get: <T = any>(url: string) => request<T>('GET', url),
  post: <T = any>(url: string, body?: unknown, opts?: { offlineQueue?: string }) => request<T>('POST', url, body, opts),
  put: <T = any>(url: string, body?: unknown) => request<T>('PUT', url, body),
  patch: <T = any>(url: string, body?: unknown) => request<T>('PATCH', url, body),
  del: <T = any>(url: string) => request<T>('DELETE', url),
  raw: request,
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export { isOfflineError };
