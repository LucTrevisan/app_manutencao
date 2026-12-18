import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { can } from '../lib/permissions.js';
import { audit, diff } from '../lib/audit.js';
import { computeNextDue, refreshPreventiveAlerts } from '../services/preventive.js';
import { broadcast } from '../lib/events.js';

export const workOrdersRouter = Router();

export const WO_STATUS = ['aberta', 'aguardando_aprovacao', 'em_execucao', 'aguardando_pecas', 'concluida', 'cancelada'] as const;
const TRANSITIONS: Record<string, string[]> = {
  aberta: ['aguardando_aprovacao', 'em_execucao', 'aguardando_pecas', 'cancelada'],
  aguardando_aprovacao: ['aberta', 'cancelada'],
  em_execucao: ['aguardando_pecas', 'cancelada'], // concluir via /complete
  aguardando_pecas: ['em_execucao', 'cancelada'],
  concluida: [],
  cancelada: [],
};

export async function nextOsNumber(q: (sql: string, p?: unknown[]) => Promise<any[]> = (s, p) => db.many(s, p)) {
  const year = new Date().getFullYear();
  const [r] = await q(`SELECT COALESCE(MAX(CAST(split_part(number,'-',3) AS INTEGER)),0) AS n FROM work_orders WHERE number LIKE $1`, [`OS-${year}-%`]);
  return `OS-${year}-${String(Number(r.n) + 1).padStart(4, '0')}`;
}

const partSchema = z.object({ name: z.string().trim().min(1), code: z.string().optional().nullable(), qty: z.coerce.number().positive(), unit_cost: z.coerce.number().min(0) });
const optDate = z.preprocess((v) => (v === '' || v == null ? null : v), z.string().nullable());
const optNum = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(0).nullable());

const baseSchema = z.object({
  equipment_id: z.coerce.number().int().positive('Selecione o equipamento'),
  type: z.enum(['corretiva', 'preventiva', 'preditiva', 'inspecao']),
  description: z.string().trim().min(5, 'Descreva o problema (mín. 5 caracteres)'),
  priority: z.enum(['baixa', 'media', 'alta', 'urgente']),
  assigned_to: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()).optional(),
  due_at: optDate.optional(),
  is_failure: z.boolean().optional(),
  diagnosis: z.string().nullable().optional(),
  procedures: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  parts: z.array(partSchema).optional(),
  checklist: z.array(z.object({ item: z.string(), done: z.boolean() })).optional(),
  labor_hours: optNum.optional(),
  downtime_hours: optNum.optional(),
  labor_cost: optNum.optional(),
  client_id: z.string().optional(),
});

const SELECT = `SELECT w.*, e.tag, e.name AS equipment_name, e.sector, e.location,
  ua.name AS assigned_name, uo.name AS opened_by_name, ap.name AS approved_by_name, p.title AS plan_title
  FROM work_orders w JOIN equipment e ON e.id=w.equipment_id
  LEFT JOIN users ua ON ua.id=w.assigned_to LEFT JOIN users uo ON uo.id=w.opened_by LEFT JOIN users ap ON ap.id=w.approved_by
  LEFT JOIN maintenance_plans p ON p.id=w.plan_id`;

workOrdersRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`w.equipment_id=$${p.length}`); }
  if (q.status) { p.push(q.status.split(',')); w.push(`w.status = ANY($${p.length}::text[])`); }
  if (q.type) { p.push(q.type); w.push(`w.type=$${p.length}`); }
  if (q.priority) { p.push(q.priority); w.push(`w.priority=$${p.length}`); }
  if (q.sector) { p.push(q.sector); w.push(`e.sector=$${p.length}`); }
  if (q.assigned === 'me') { p.push(req.user!.id); w.push(`w.assigned_to=$${p.length}`); }
  if (q.from) { p.push(q.from); w.push(`w.opened_at >= $${p.length}`); }
  if (q.to) { p.push(q.to + 'T23:59:59'); w.push(`w.opened_at <= $${p.length}`); }
  if (q.q) { p.push(`%${q.q}%`); w.push(`(w.number ILIKE $${p.length} OR w.description ILIKE $${p.length} OR e.tag ILIKE $${p.length})`); }
  res.json(await db.many(`${SELECT} ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
    ORDER BY CASE w.status WHEN 'concluida' THEN 2 WHEN 'cancelada' THEN 3 ELSE 1 END,
      CASE w.priority WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, w.opened_at DESC LIMIT 1000`, p));
}));

workOrdersRouter.get('/:id', ah(async (req, res) => {
  const id = intParam(req.params.id);
  const wo = await db.one<any>(`${SELECT} WHERE w.id=$1`, [id]);
  if (!wo) throw new HttpError(404, 'Ordem de serviço não encontrada');
  const [photos, documents, history] = await Promise.all([
    db.many('SELECT p.*, u.name AS user_name FROM photos p LEFT JOIN users u ON u.id=p.user_id WHERE work_order_id=$1 ORDER BY taken_at', [id]),
    db.many('SELECT * FROM documents WHERE work_order_id=$1 OR (equipment_id=$2 AND work_order_id IS NULL) ORDER BY created_at DESC', [id, wo.equipment_id]),
    db.many("SELECT * FROM audit_log WHERE entity='os' AND entity_id=$1::text ORDER BY created_at", [id]),
  ]);
  res.json({ ...wo, photos, documents, history });
}));

workOrdersRouter.post('/', requirePerm('os:create'), ah(async (req, res) => {
  const b = parse(baseSchema, req.body);
  const eq = await db.one<any>('SELECT id, status FROM equipment WHERE id=$1', [b.equipment_id]);
  if (!eq) throw new HttpError(404, 'Equipamento não encontrado');
  if (eq.status === 'desativado') throw new HttpError(400, 'Não é possível abrir OS para equipamento desativado');
  if (b.client_id) {
    const dup = await db.one<any>(`SELECT entity_id FROM audit_log WHERE action='criar' AND entity='os' AND details->>'client_id'=$1`, [b.client_id]);
    if (dup) return res.json({ id: Number(dup.entity_id), duplicated: true });
  }
  // Quem não pode aprovar abre a OS em "aguardando aprovação"
  const status = can(req.user!.role, 'os:approve') ? 'aberta' : 'aguardando_aprovacao';
  const wo = await db.tx(async (q) => {
    const number = await nextOsNumber(q);
    const [r] = await q<any>(`INSERT INTO work_orders (number, equipment_id, type, description, priority, status, is_failure, assigned_to, opened_by, due_at, notes, checklist)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [number, b.equipment_id, b.type, b.description, b.priority, status, b.is_failure ?? b.type === 'corretiva', b.assigned_to ?? null, req.user!.id, b.due_at ?? null, b.notes ?? null, JSON.stringify(b.checklist ?? [])]);
    return r;
  });
  await audit(req.user, 'criar', 'os', wo.id, { numero: wo.number, status, client_id: b.client_id });
  broadcast('workorders', { id: wo.id });
  res.status(201).json(wo);
}));

workOrdersRouter.put('/:id', requirePerm('os:edit'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const cur = await db.one<any>('SELECT * FROM work_orders WHERE id=$1', [id]);
  if (!cur) throw new HttpError(404, 'Ordem de serviço não encontrada');
  if (['concluida', 'cancelada'].includes(cur.status)) throw new HttpError(400, 'OS encerrada não pode ser editada');
  const b = parse(baseSchema, req.body);
  const parts = b.parts ?? cur.parts;
  const partsCost = parts.reduce((s: number, p: any) => s + p.qty * p.unit_cost, 0);
  const labor = b.labor_cost ?? Number(cur.labor_cost);
  const upd = {
    type: b.type, description: b.description, priority: b.priority, assigned_to: b.assigned_to ?? null, due_at: b.due_at ?? null,
    is_failure: b.is_failure ?? cur.is_failure, diagnosis: b.diagnosis ?? cur.diagnosis, procedures: b.procedures ?? cur.procedures,
    notes: b.notes ?? cur.notes, parts, checklist: b.checklist ?? cur.checklist, labor_hours: b.labor_hours ?? cur.labor_hours,
    downtime_hours: b.downtime_hours ?? cur.downtime_hours, labor_cost: labor, parts_cost: partsCost, total_cost: labor + partsCost,
  };
  const wo = await db.one<any>(`UPDATE work_orders SET type=$1, description=$2, priority=$3, assigned_to=$4, due_at=$5, is_failure=$6, diagnosis=$7,
    procedures=$8, notes=$9, parts=$10, checklist=$11, labor_hours=$12, downtime_hours=$13, labor_cost=$14, parts_cost=$15, total_cost=$16, updated_at=now()
    WHERE id=$17 RETURNING *`,
    [upd.type, upd.description, upd.priority, upd.assigned_to, upd.due_at, upd.is_failure, upd.diagnosis, upd.procedures, upd.notes,
      JSON.stringify(upd.parts), JSON.stringify(upd.checklist), upd.labor_hours, upd.downtime_hours, upd.labor_cost, upd.parts_cost, upd.total_cost, id]);
  const ch = diff(cur, { ...upd, due_at: upd.due_at ? new Date(upd.due_at) : null });
  if (Object.keys(ch).length) await audit(req.user, 'editar', 'os', id, ch);
  res.json(wo);
}));

async function syncEquipmentStatus(equipmentId: number) {
  const r = await db.one<any>(`SELECT COUNT(*)::int AS n FROM work_orders WHERE equipment_id=$1 AND status IN ('em_execucao','aguardando_pecas') AND type IN ('corretiva','preventiva','preditiva')`, [equipmentId]);
  const e = await db.one<any>('SELECT status FROM equipment WHERE id=$1', [equipmentId]);
  if (!e || e.status === 'desativado' || e.status === 'parado') return;
  const next = r!.n > 0 ? 'manutencao' : 'operacao';
  if (next !== e.status) await db.many('UPDATE equipment SET status=$1, updated_at=now() WHERE id=$2', [next, equipmentId]);
}

workOrdersRouter.post('/:id/status', requirePerm('os:edit'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const { status, reason } = parse(z.object({ status: z.enum(WO_STATUS), reason: z.string().max(500).optional() }), req.body);
  const cur = await db.one<any>('SELECT * FROM work_orders WHERE id=$1', [id]);
  if (!cur) throw new HttpError(404, 'Ordem de serviço não encontrada');
  if (status === 'concluida') throw new HttpError(400, 'Use a finalização com assinatura para concluir a OS');
  if (!TRANSITIONS[cur.status]?.includes(status)) throw new HttpError(400, `Transição não permitida: ${cur.status} → ${status}`);
  if (cur.status === 'aguardando_aprovacao' && status === 'aberta' && !can(req.user!.role, 'os:approve')) throw new HttpError(403, 'Apenas perfis com permissão de aprovação podem aprovar a OS');
  if (status === 'cancelada' && !reason) throw new HttpError(400, 'Informe o motivo do cancelamento');
  const approved = cur.status === 'aguardando_aprovacao' && status === 'aberta';
  const wo = await db.one<any>(`UPDATE work_orders SET status=$1, started_at = CASE WHEN $1='em_execucao' AND started_at IS NULL THEN now() ELSE started_at END,
    approved_by = CASE WHEN $3 THEN $4::int ELSE approved_by END, approved_at = CASE WHEN $3 THEN now() ELSE approved_at END,
    notes = CASE WHEN $5::text IS NOT NULL THEN COALESCE(notes || E'\n', '') || $5::text ELSE notes END, updated_at=now() WHERE id=$2 RETURNING *`,
    [status, id, approved, req.user!.id, reason ? `[${status}] ${reason}` : null]);
  await syncEquipmentStatus(cur.equipment_id);
  await audit(req.user, approved ? 'aprovar' : 'alterar_status', 'os', id, { de: cur.status, para: status, motivo: reason });
  broadcast('workorders', { id });
  res.json(wo);
}));

const completeSchema = z.object({
  diagnosis: z.string().trim().min(3, 'Informe o diagnóstico'),
  procedures: z.string().trim().min(3, 'Descreva os procedimentos executados'),
  parts: z.array(partSchema).default([]),
  labor_hours: z.coerce.number().min(0, 'Tempo inválido'),
  downtime_hours: z.coerce.number().min(0, 'Tempo inválido').default(0),
  labor_cost: z.coerce.number().min(0).default(0),
  is_failure: z.boolean().optional(),
  checklist: z.array(z.object({ item: z.string(), done: z.boolean() })).optional(),
  notes: z.string().optional().nullable(),
  signed_by_name: z.string().trim().min(3, 'Informe o nome do responsável'),
  signature_data: z.string().startsWith('data:image/', 'Assinatura inválida').max(600_000).optional().nullable(),
  confirm: z.literal(true, { message: 'É necessário confirmar a conclusão' }),
});

workOrdersRouter.post('/:id/complete', requirePerm('os:complete'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const b = parse(completeSchema, req.body);
  const cur = await db.one<any>('SELECT w.*, e.operating_hours FROM work_orders w JOIN equipment e ON e.id=w.equipment_id WHERE w.id=$1', [id]);
  if (!cur) throw new HttpError(404, 'Ordem de serviço não encontrada');
  if (!['em_execucao', 'aberta', 'aguardando_pecas'].includes(cur.status)) throw new HttpError(400, `OS com status "${cur.status}" não pode ser concluída`);
  const pending = (b.checklist ?? cur.checklist).filter((c: any) => !c.done);
  if (pending.length) throw new HttpError(400, `Checklist incompleto: ${pending.length} item(ns) pendente(s)`);
  const partsCost = b.parts.reduce((s, p) => s + p.qty * p.unit_cost, 0);
  const wo = await db.tx(async (q) => {
    const [w] = await q<any>(`UPDATE work_orders SET status='concluida', completed_at=now(), started_at=COALESCE(started_at, now()), diagnosis=$1, procedures=$2, parts=$3,
      labor_hours=$4, downtime_hours=$5, labor_cost=$6, parts_cost=$7, total_cost=$8, is_failure=$9, checklist=$10,
      notes=COALESCE($11, notes), signed_by_name=$12, signature_data=$13, signed_at=now(), updated_at=now() WHERE id=$14 RETURNING *`,
      [b.diagnosis, b.procedures, JSON.stringify(b.parts), b.labor_hours, b.downtime_hours, b.labor_cost, partsCost, b.labor_cost + partsCost,
        b.is_failure ?? cur.is_failure, JSON.stringify(b.checklist ?? cur.checklist), b.notes ?? null, b.signed_by_name, b.signature_data ?? null, id]);
    if (cur.plan_id) {
      const [plan] = await q<any>('SELECT * FROM maintenance_plans WHERE id=$1', [cur.plan_id]);
      if (plan) {
        const upd = { ...plan, last_done_at: new Date(), last_done_hours: Number(cur.operating_hours) };
        const nd = computeNextDue(upd, Number(cur.operating_hours));
        await q('UPDATE maintenance_plans SET last_done_at=now(), last_done_hours=$1, next_due_at=$2, next_due_hours=$3 WHERE id=$4',
          [cur.operating_hours, nd.next_due_at?.toISOString() ?? null, nd.next_due_hours, plan.id]);
      }
    }
    return w;
  });
  await syncEquipmentStatus(cur.equipment_id);
  await audit(req.user, 'concluir', 'os', id, { assinado_por: b.signed_by_name, assinatura_digital: !!b.signature_data, custo_total: b.labor_cost + partsCost });
  refreshPreventiveAlerts().catch(() => undefined);
  broadcast('workorders', { id });
  res.json(wo);
}));
