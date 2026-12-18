import { db } from '../db/index.js';
import type { AuthUser } from './auth.js';

export async function audit(user: AuthUser | undefined | null, action: string, entity: string, entityId: unknown, details?: unknown) {
  try {
    await db.many(
      'INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5,$6)',
      [user?.id ?? null, user?.name ?? 'sistema', action, entity, entityId == null ? null : String(entityId), details ? JSON.stringify(details) : null]);
  } catch (e) { console.error('[audit] falha ao registrar', e); }
}

/** Retorna apenas campos alterados (para trilha de auditoria). */
export function diff(before: Record<string, any>, after: Record<string, any>) {
  const out: Record<string, { de: unknown; para: unknown }> = {};
  for (const k of Object.keys(after)) {
    const a = before?.[k], b = after[k];
    const na = a instanceof Date ? a.toISOString() : a, nb = b instanceof Date ? b.toISOString() : b;
    if (JSON.stringify(na ?? null) !== JSON.stringify(nb ?? null)) out[k] = { de: na ?? null, para: nb ?? null };
  }
  return out;
}
