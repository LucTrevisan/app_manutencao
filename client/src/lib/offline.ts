/**
 * Operação offline em campo: requisições de escrita (inspeções, medições, OS) feitas
 * sem rede são guardadas no IndexedDB e reenviadas quando a conexão volta.
 * O servidor usa `client_id` para evitar duplicidade no reenvio.
 */
import { get, set } from 'idb-keyval';

export interface QueuedRequest { id: string; method: string; url: string; body: any; label: string; createdAt: string; attempts: number; lastError?: string }
const KEY = 'cmms_offline_queue';
const listeners = new Set<(q: QueuedRequest[]) => void>();

export const isOfflineError = (e: any) => e?.status === 0;
export async function getQueue(): Promise<QueuedRequest[]> { return (await get(KEY)) ?? []; }
async function save(q: QueuedRequest[]) { await set(KEY, q); listeners.forEach((l) => l(q)); }
export function subscribeQueue(fn: (q: QueuedRequest[]) => void) { listeners.add(fn); getQueue().then(fn); return () => { listeners.delete(fn); }; }

export async function enqueue(r: Omit<QueuedRequest, 'id' | 'createdAt' | 'attempts'>) {
  const q = await getQueue();
  const id = crypto.randomUUID?.() ?? String(Date.now() + Math.random());
  const body = r.body && typeof r.body === 'object' && !Array.isArray(r.body) && !r.body.__photo ? { client_id: id, ...r.body } : r.body;
  q.push({ ...r, body, id, createdAt: new Date().toISOString(), attempts: 0 });
  await save(q);
}

let syncing = false;
export async function syncQueue(): Promise<{ sent: number; failed: number }> {
  if (syncing || !navigator.onLine) return { sent: 0, failed: 0 };
  syncing = true;
  let sent = 0, failed = 0;
  try {
    const q = await getQueue();
    const remaining: QueuedRequest[] = [];
    for (const item of q) {
      try {
        const token = localStorage.getItem('cmms_token');
        const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        let res: Response;
        if (item.body?.__photo) {
          const fd = new FormData();
          for (const [k, v] of Object.entries(item.body.__photo.fields as Record<string, string>)) fd.append(k, v);
          fd.append('photo', await (await fetch(item.body.__photo.dataUrl)).blob(), 'foto-offline.jpg');
          res = await fetch(`/api${item.url}`, { method: 'POST', headers: auth, body: fd });
        } else {
          res = await fetch(`/api${item.url}`, { method: item.method, headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(item.body) });
        }
        if (res.ok) { sent++; continue; }
        const data = await res.json().catch(() => ({}));
        // erros de validação não se resolvem com novo envio: mantém para revisão manual
        remaining.push({ ...item, attempts: item.attempts + 1, lastError: data.error || `HTTP ${res.status}` }); failed++;
      } catch { remaining.push(item); failed++; break; }
    }
    await save(remaining);
  } finally { syncing = false; }
  return { sent, failed };
}

export async function discard(id: string) { await save((await getQueue()).filter((x) => x.id !== id)); }

/** Foto capturada sem rede: guardada como dataURL e enviada como multipart na sincronização. */
export async function enqueuePhoto(fields: Record<string, string>, dataUrl: string) {
  await enqueue({ method: 'POST', url: '/photos', body: { __photo: { fields, dataUrl } }, label: 'Fotografia' });
}
