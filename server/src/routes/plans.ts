import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { addInterval, computeNextDue, planState, refreshPreventiveAlerts } from '../services/preventive.js';
import { nextOsNumber } from './workorders.js';

export const plansRouter = Router();

const schema = z.object({
  equipment_id: z.coerce.number().int().positive('Selecione o equipamento'),
  title: z.string().trim().min(3, 'Título obrigatório'),
  procedure: z.string().trim().optional().nullable(),
  frequency_type: z.enum(['dias', 'semanas', 'meses', 'horas']),
  frequency_value: z.coerce.number().int().positive('Frequência deve ser maior que zero'),
  checklist: z.array(z.string().trim().min(1)).default([]),
  responsible_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()),
  estimated_minutes: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(0).nullable()),
  materials: z.string().optional().nullable(),
  tools: z.string().optional().nullable(),
  approval_criteria: z.string().optional().nullable(),
  last_done_at: z.preprocess((v) => (v === '' ? null : v), z.string().nullable().optional()),
  active: z.boolean().default(true),
});

const SELECT = `SELECT p.*, e.tag, e.name AS equipment_name, e.sector, e.operating_hours, u.name AS responsible_name,
  (SELECT w.id FROM work_orders w WHERE w.plan_id=p.id AND w.status NOT IN ('concluida','cancelada') ORDER BY w.opened_at DESC LIMIT 1) AS open_order_id
  FROM maintenance_plans p JOIN equipment e ON e.id=p.equipment_id LEFT JOIN users u ON u.id=p.responsible_id`;

plansRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`p.equipment_id=$${p.length}`); }
  const rows = await db.many<any>(`${SELECT} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.next_due_at NULLS LAST, p.title`, p);
  const out = rows.map((r) => ({ ...r, ...planState(r, r.operating_hours) }));
  res.json(q.state ? out.filter((r) => r.state === q.state) : out);
}));

/** Eventos de calendário: projeta vencimentos futuros dos planos por calendário + OS com data prevista. */
plansRouter.get('/calendar', ah(async (req, res) => {
  const from = new Date(String(req.query.from || new Date().toISOString().slice(0, 8) + '01'));
  const to = new Date(String(req.query.to || addInterval(from, 'meses', 1).toISOString()));
  const plans = await db.many<any>(`${SELECT} WHERE p.active`);
  const events: any[] = [];
  for (const p of plans) {
    if (p.frequency_type === 'horas') {
      // estimativa de data por horas: assume média de 16 h/dia somente se houver vencimento em horas
      const st = planState(p, p.operating_hours);
      if (st.remaining != null) {
        const d = new Date(Date.now() + (st.remaining / 16) * 86_400_000);
        if (d >= from && d <= to) events.push({ kind: 'plano', planId: p.id, date: d.toISOString(), title: p.title, tag: p.tag, state: st.state, estimated: true });
      }
      continue;
    }
    let d = p.next_due_at ? new Date(p.next_due_at) : null;
    let guard = 0;
    while (d && d <= to && guard++ < 60) {
      if (d >= from) events.push({ kind: 'plano', planId: p.id, date: d.toISOString(), title: p.title, tag: p.tag, state: d < new Date() ? 'vencida' : planState({ ...p, next_due_at: d }, 0).state });
      d = addInterval(d, p.frequency_type, p.frequency_value);
    }
  }
  const wos = await db.many<any>(`SELECT w.id, w.number, w.due_at, w.status, w.type, e.tag FROM work_orders w JOIN equipment e ON e.id=w.equipment_id
    WHERE w.due_at BETWEEN $1 AND $2 AND w.status NOT IN ('cancelada')`, [from.toISOString(), to.toISOString()]);
  for (const w of wos) events.push({ kind: 'os', orderId: w.id, date: new Date(w.due_at).toISOString(), title: `${w.number} (${w.type})`, tag: w.tag, state: w.status });
  res.json(events.sort((a, b) => a.date.localeCompare(b.date)));
}));

async function save(b: z.infer<typeof schema>, id?: number) {
  const eq = await db.one<any>('SELECT operating_hours FROM equipment WHERE id=$1', [b.equipment_id]);
  if (!eq) throw new HttpError(404, 'Equipamento não encontrado');
  const prev = id ? await db.one<any>('SELECT * FROM maintenance_plans WHERE id=$1', [id]) : null;
  const lastDoneAt = b.last_done_at ? new Date(b.last_done_at) : prev?.last_done_at ?? null;
  const lastDoneHours = b.frequency_type === 'horas' ? (prev?.last_done_hours ?? Number(eq.operating_hours)) : prev?.last_done_hours ?? null;
  const nd = computeNextDue({ frequency_type: b.frequency_type, frequency_value: b.frequency_value, last_done_at: lastDoneAt, last_done_hours: lastDoneHours, created_at: prev?.created_at ?? new Date() }, Number(eq.operating_hours));
  const vals = [b.equipment_id, b.title, b.procedure ?? null, b.frequency_type, b.frequency_value, JSON.stringify(b.checklist), b.responsible_id, b.estimated_minutes,
    b.materials ?? null, b.tools ?? null, b.approval_criteria ?? null, lastDoneAt ? new Date(lastDoneAt).toISOString() : null, lastDoneHours, nd.next_due_at?.toISOString() ?? null, nd.next_due_hours, b.active];
  if (id) return db.one<any>(`UPDATE maintenance_plans SET equipment_id=$1, title=$2, procedure=$3, frequency_type=$4, frequency_value=$5, checklist=$6, responsible_id=$7,
    estimated_minutes=$8, materials=$9, tools=$10, approval_criteria=$11, last_done_at=$12, last_done_hours=$13, next_due_at=$14, next_due_hours=$15, active=$16 WHERE id=$17 RETURNING *`, [...vals, id]);
  return db.one<any>(`INSERT INTO maintenance_plans (equipment_id, title, procedure, frequency_type, frequency_value, checklist, responsible_id, estimated_minutes,
    materials, tools, approval_criteria, last_done_at, last_done_hours, next_due_at, next_due_hours, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`, vals);
}

plansRouter.post('/', requirePerm('plan:manage'), ah(async (req, res) => {
  const p = await save(parse(schema, req.body));
  await audit(req.user, 'criar', 'plano', p.id, { titulo: p.title, equipamento: p.equipment_id });
  refreshPreventiveAlerts().catch(() => undefined);
  res.status(201).json(p);
}));

plansRouter.put('/:id', requirePerm('plan:manage'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const p = await save(parse(schema, req.body), id);
  if (!p) throw new HttpError(404, 'Plano não encontrado');
  await audit(req.user, 'editar', 'plano', id, { titulo: p.title });
  refreshPreventiveAlerts().catch(() => undefined);
  res.json(p);
}));

plansRouter.delete('/:id', requirePerm('plan:manage'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const p = await db.one<any>('DELETE FROM maintenance_plans WHERE id=$1 RETURNING id, title', [id]);
  if (!p) throw new HttpError(404, 'Plano não encontrado');
  await audit(req.user, 'excluir', 'plano', id, { titulo: p.title });
  refreshPreventiveAlerts().catch(() => undefined);
  res.json({ ok: true });
}));

/** Gera a OS preventiva a partir do plano (checklist incluso). */
plansRouter.post('/:id/generate-order', requirePerm('os:create'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const p = await db.one<any>(`${SELECT} WHERE p.id=$1`, [id]);
  if (!p) throw new HttpError(404, 'Plano não encontrado');
  if (p.open_order_id) throw new HttpError(409, 'Já existe OS aberta para este plano', { orderId: p.open_order_id });
  const wo = await db.tx(async (q) => {
    const number = await nextOsNumber(q);
    const [r] = await q<any>(`INSERT INTO work_orders (number, equipment_id, plan_id, type, description, priority, status, is_failure, assigned_to, opened_by, due_at, checklist, procedures)
      VALUES ($1,$2,$3,'preventiva',$4,'media','aberta',false,$5,$6,$7,$8,$9) RETURNING *`,
      [number, p.equipment_id, p.id, `Preventiva: ${p.title}`, p.responsible_id, req.user!.id, p.next_due_at ?? null,
        JSON.stringify((p.checklist as string[]).map((item) => ({ item, done: false }))), null]);
    return r;
  });
  await audit(req.user, 'criar', 'os', wo.id, { numero: wo.number, plano: p.id });
  res.status(201).json(wo);
}));
