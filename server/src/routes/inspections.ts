import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { insertMeasurements } from '../services/measurements.js';
import { refreshPreventiveAlerts } from '../services/preventive.js';

export const inspectionsRouter = Router();

inspectionsRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`i.equipment_id=$${p.length}`); }
  if (q.condition) { p.push(q.condition); w.push(`i.condition=$${p.length}`); }
  if (q.from) { p.push(q.from); w.push(`i.performed_at >= $${p.length}`); }
  if (q.to) { p.push(q.to + 'T23:59:59'); w.push(`i.performed_at <= $${p.length}`); }
  res.json(await db.many(`SELECT i.*, e.tag, e.name AS equipment_name, e.sector, u.name AS inspector_name,
      (SELECT COUNT(*) FROM photos ph WHERE ph.inspection_id=i.id)::int AS photo_count
    FROM inspections i JOIN equipment e ON e.id=i.equipment_id LEFT JOIN users u ON u.id=i.inspector_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY i.performed_at DESC LIMIT 500`, p));
}));

inspectionsRouter.get('/:id', ah(async (req, res) => {
  const id = intParam(req.params.id);
  const i = await db.one<any>(`SELECT i.*, e.tag, e.name AS equipment_name, e.sector, e.location, u.name AS inspector_name
    FROM inspections i JOIN equipment e ON e.id=i.equipment_id LEFT JOIN users u ON u.id=i.inspector_id WHERE i.id=$1`, [id]);
  if (!i) throw new HttpError(404, 'Inspeção não encontrada');
  const photos = await db.many('SELECT p.*, u.name AS user_name FROM photos p LEFT JOIN users u ON u.id=p.user_id WHERE inspection_id=$1 ORDER BY taken_at', [id]);
  res.json({ ...i, photos });
}));

const schema = z.object({
  equipment_id: z.coerce.number().int().positive('Selecione o equipamento'),
  performed_at: z.string().optional(),
  condition: z.enum(['normal', 'atencao', 'alerta', 'critico']),
  summary: z.string().trim().min(5, 'Descreva as condições encontradas (mín. 5 caracteres)'),
  findings: z.string().trim().optional().nullable(),
  recommendations: z.string().trim().optional().nullable(),
  checklist: z.array(z.object({ item: z.string(), status: z.enum(['ok', 'nok', 'na']), note: z.string().optional().nullable() })).default([]),
  readings: z.array(z.object({ variable: z.string(), value: z.coerce.number().finite() })).default([]),
  photo_ids: z.array(z.number().int()).default([]),
  client_id: z.string().optional(), // idempotência p/ sincronização offline
});

inspectionsRouter.post('/', requirePerm('inspection:create'), ah(async (req, res) => {
  const b = parse(schema, req.body);
  const eq = await db.one<any>('SELECT id, status FROM equipment WHERE id=$1', [b.equipment_id]);
  if (!eq) throw new HttpError(404, 'Equipamento não encontrado');
  if (eq.status === 'desativado') throw new HttpError(400, 'Equipamento desativado');
  if (b.client_id) {
    const dup = await db.one<any>(`SELECT entity_id FROM audit_log WHERE action='criar' AND entity='inspecao' AND details->>'client_id'=$1`, [b.client_id]);
    if (dup) return res.status(200).json({ id: Number(dup.entity_id), duplicated: true });
  }
  const when = b.performed_at ? new Date(b.performed_at) : new Date();
  const i = await db.one<any>(`INSERT INTO inspections (equipment_id, inspector_id, performed_at, condition, summary, findings, recommendations, checklist, readings)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [b.equipment_id, req.user!.id, when.toISOString(), b.condition, b.summary, b.findings ?? null, b.recommendations ?? null, JSON.stringify(b.checklist), JSON.stringify(b.readings)]);
  if (b.photo_ids.length) await db.many('UPDATE photos SET inspection_id=$1 WHERE id = ANY($2::int[]) AND equipment_id=$3', [i.id, b.photo_ids, b.equipment_id]);
  if (b.readings.length) await insertMeasurements(b.readings.map((r) => ({ equipment_id: b.equipment_id, variable: r.variable, value: r.value, measured_at: when.toISOString() })), 'inspecao', req.user!.id);
  if (b.condition === 'alerta' || b.condition === 'critico')
    await db.many(`INSERT INTO alerts (equipment_id, source, severity, rule, message, dedupe_key) VALUES ($1,'inspecao',$2,'inspecao_anomalia',$3,$4)`,
      [b.equipment_id, b.condition, `Inspeção registrou condição ${b.condition === 'critico' ? 'CRÍTICA' : 'de ALERTA'}: ${b.summary.slice(0, 160)}`, `inspres:${i.id}`]);
  await audit(req.user, 'criar', 'inspecao', i.id, { equipamento: b.equipment_id, condicao: b.condition, client_id: b.client_id });
  refreshPreventiveAlerts().catch(() => undefined);
  res.status(201).json(i);
}));
