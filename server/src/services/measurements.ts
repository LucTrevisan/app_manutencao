import { db } from '../db/index.js';
import { broadcast } from '../lib/events.js';
import { analyzeEquipment, syncPredictiveAlerts } from './analytics.js';
import { normalizeVariable, variableInfo } from './variables.js';
import { HttpError } from '../lib/http.js';

export interface MeasurementInput { equipment_id: number; variable: string; value: number; measured_at?: string | Date; }

const pending = new Map<number, NodeJS.Timeout>();
/** Reanálise com debounce: vários pontos chegando juntos (CSV/MQTT) geram uma única análise. */
export function scheduleAnalysis(equipmentId: number, delay = 400) {
  clearTimeout(pending.get(equipmentId));
  pending.set(equipmentId, setTimeout(async () => {
    pending.delete(equipmentId);
    try {
      const a = await analyzeEquipment(equipmentId);
      const created = await syncPredictiveAlerts(a);
      broadcast('analysis', { equipmentId, condition: a.condition });
      if (created.length) broadcast('alerts', { equipmentId, created });
    } catch (e) { console.error('[analise] falha', e); }
  }, delay));
}

export async function insertMeasurements(items: MeasurementInput[], source: 'manual' | 'csv' | 'mqtt' | 'inspecao' | 'api', userId: number | null) {
  if (!items.length) return { inserted: 0, rejected: [] as { index: number; reason: string }[] };
  const eqIds = [...new Set(items.map((i) => i.equipment_id))];
  const eqs = await db.many<{ id: number; status: string }>('SELECT id, status FROM equipment WHERE id = ANY($1::int[])', [eqIds]);
  const valid = new Set(eqs.filter((e) => e.status !== 'desativado').map((e) => e.id));
  const rejected: { index: number; reason: string }[] = [];
  const rows: [number, string, number, string, string][] = [];
  items.forEach((it, index) => {
    const v = normalizeVariable(it.variable);
    if (!valid.has(it.equipment_id)) return rejected.push({ index, reason: 'equipamento inexistente ou desativado' });
    if (!v) return rejected.push({ index, reason: `variável desconhecida "${it.variable}"` });
    if (typeof it.value !== 'number' || !Number.isFinite(it.value)) return rejected.push({ index, reason: 'valor não numérico' });
    const t = it.measured_at ? new Date(it.measured_at) : new Date();
    if (isNaN(t.getTime())) return rejected.push({ index, reason: 'data inválida' });
    if (t.getTime() > Date.now() + 5 * 60_000) return rejected.push({ index, reason: 'data no futuro' });
    rows.push([it.equipment_id, v, it.value, variableInfo(v).unit, t.toISOString()]);
  });
  if (!rows.length && rejected.length) throw new HttpError(400, 'Nenhuma medição válida', rejected.slice(0, 20));
  // inserção em lote via UNNEST
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000);
    await db.many(
      `INSERT INTO measurements (equipment_id, variable, value, unit, measured_at, source, user_id)
       SELECT * , $6::text, $7::int FROM UNNEST($1::int[], $2::text[], $3::float8[], $4::text[], $5::timestamptz[])`,
      [chunk.map((r) => r[0]), chunk.map((r) => r[1]), chunk.map((r) => r[2]), chunk.map((r) => r[3]), chunk.map((r) => r[4]), source, userId]);
  }
  // horímetro atualiza horas de operação do equipamento
  for (const r of rows.filter((r) => r[1] === 'horas'))
    await db.many('UPDATE equipment SET operating_hours = GREATEST(operating_hours, $1), updated_at=now() WHERE id=$2', [r[2], r[0]]);
  const touched = [...new Set(rows.map((r) => r[0]))];
  touched.forEach((id) => scheduleAnalysis(id));
  broadcast('measurements', { equipmentIds: touched, count: rows.length, source, latest: rows.slice(-20).map((r) => ({ equipment_id: r[0], variable: r[1], value: r[2], unit: r[3], measured_at: r[4] })) });
  return { inserted: rows.length, rejected };
}
