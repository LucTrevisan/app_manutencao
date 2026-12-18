import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { computeKpis } from '../services/kpi.js';
import { planState, refreshPreventiveAlerts } from '../services/preventive.js';
import { analyzeEquipment } from '../services/analytics.js';
import { mqttStatus } from '../services/mqtt.js';

export const alertsRouter = Router();

alertsRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  p.push(q.status ? q.status.split(',') : ['ativo', 'reconhecido']); w.push(`a.status = ANY($${p.length}::text[])`);
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`a.equipment_id=$${p.length}`); }
  if (q.severity) { p.push(q.severity); w.push(`a.severity=$${p.length}`); }
  if (q.source) { p.push(q.source); w.push(`a.source=$${p.length}`); }
  res.json(await db.many(`SELECT a.*, e.tag, e.name AS equipment_name, e.sector, u.name AS acknowledged_by_name FROM alerts a
    JOIN equipment e ON e.id=a.equipment_id LEFT JOIN users u ON u.id=a.acknowledged_by WHERE ${w.join(' AND ')}
    ORDER BY CASE a.severity WHEN 'critico' THEN 0 WHEN 'alerta' THEN 1 ELSE 2 END, a.updated_at DESC LIMIT 500`, p));
}));

alertsRouter.post('/:id/:action', requirePerm('alert:manage'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const action = String(req.params.action);
  if (!['acknowledge', 'resolve'].includes(action)) throw new HttpError(404, 'Ação inválida');
  const a = action === 'acknowledge'
    ? await db.one<any>("UPDATE alerts SET status='reconhecido', acknowledged_by=$1, updated_at=now() WHERE id=$2 AND status='ativo' RETURNING *", [req.user!.id, id])
    : await db.one<any>("UPDATE alerts SET status='resolvido', resolved_at=now(), acknowledged_by=COALESCE(acknowledged_by,$1), updated_at=now() WHERE id=$2 AND status<>'resolvido' RETURNING *", [req.user!.id, id]);
  if (!a) throw new HttpError(404, 'Alerta não encontrado ou já tratado');
  await audit(req.user, action === 'acknowledge' ? 'reconhecer' : 'resolver', 'alerta', id, { mensagem: a.message });
  res.json(a);
}));

export const dashboardRouter = Router();

dashboardRouter.get('/', ah(async (req, res) => {
  const days = Math.min(730, Math.max(7, Number(req.query.days) || 180));
  const to = new Date(), from = new Date(Date.now() - days * 86_400_000);
  const [eqs, wo, alerts, kpis, plans, attention, recentWo] = await Promise.all([
    db.one<any>(`SELECT COUNT(*) FILTER (WHERE status<>'desativado')::int AS total, COUNT(*) FILTER (WHERE status='operacao')::int AS operacao,
      COUNT(*) FILTER (WHERE status='manutencao')::int AS manutencao, COUNT(*) FILTER (WHERE status='parado')::int AS parado,
      COUNT(*) FILTER (WHERE status='desativado')::int AS desativado,
      COUNT(*) FILTER (WHERE status<>'desativado' AND EXISTS (SELECT 1 FROM alerts a WHERE a.equipment_id=equipment.id AND a.status<>'resolvido'))::int AS com_alerta FROM equipment`),
    db.one<any>(`SELECT COUNT(*) FILTER (WHERE status NOT IN ('concluida','cancelada'))::int AS abertas,
      COUNT(*) FILTER (WHERE status='concluida' AND completed_at >= $1)::int AS concluidas,
      COUNT(*) FILTER (WHERE status='aguardando_aprovacao')::int AS aguardando_aprovacao,
      COUNT(*) FILTER (WHERE status NOT IN ('concluida','cancelada') AND due_at < now())::int AS atrasadas FROM work_orders`, [from.toISOString()]),
    db.one<any>(`SELECT COUNT(*) FILTER (WHERE severity='critico')::int AS critico, COUNT(*) FILTER (WHERE severity='alerta')::int AS alerta,
      COUNT(*) FILTER (WHERE severity='atencao')::int AS atencao FROM alerts WHERE status<>'resolvido'`),
    computeKpis({ from, to }),
    db.many<any>(`SELECT p.*, e.tag, e.operating_hours FROM maintenance_plans p JOIN equipment e ON e.id=p.equipment_id WHERE p.active AND e.status<>'desativado'`),
    db.many<any>(`SELECT e.id, e.tag, e.name, e.status, e.sector,
        MAX(CASE a.severity WHEN 'critico' THEN 3 WHEN 'alerta' THEN 2 WHEN 'atencao' THEN 1 END) AS level, COUNT(a.id)::int AS alerts,
        (ARRAY_AGG(a.message ORDER BY CASE a.severity WHEN 'critico' THEN 0 WHEN 'alerta' THEN 1 ELSE 2 END))[1] AS top_message
      FROM equipment e JOIN alerts a ON a.equipment_id=e.id AND a.status<>'resolvido' WHERE e.status<>'desativado'
      GROUP BY e.id ORDER BY level DESC, alerts DESC LIMIT 10`),
    db.many<any>(`SELECT w.id, w.number, w.type, w.status, w.priority, w.opened_at, e.tag FROM work_orders w JOIN equipment e ON e.id=w.equipment_id ORDER BY w.opened_at DESC LIMIT 6`),
  ]);
  const states = plans.map((p) => planState(p, p.operating_hours).state);
  res.json({
    periodDays: days,
    equipment: eqs, workOrders: wo, alerts,
    preventive: { total: plans.length, vencidas: states.filter((s) => s === 'vencida').length, proximas: states.filter((s) => s === 'proxima').length },
    kpis, attention, recentWorkOrders: recentWo,
    availabilityNote: kpis.failures === 0 ? 'Sem falhas registradas no período: MTBF não estimável.' : null,
  });
}));

/** Dados consolidados para relatórios (o PDF é composto no cliente). */
export const reportsRouter = Router();

reportsRouter.get('/management', requirePerm('report:view'), ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const from = q.from ? new Date(q.from) : new Date(Date.now() - 180 * 86_400_000);
  const to = q.to ? new Date(q.to + 'T23:59:59') : new Date();
  const kpis = await computeKpis({ from, to, equipmentId: q.equipmentId ? Number(q.equipmentId) : undefined, sector: q.sector || undefined, type: q.type || undefined });
  const critical = await db.many<any>(`SELECT e.id, e.tag, e.name, e.sector, a.severity, a.message FROM alerts a JOIN equipment e ON e.id=a.equipment_id
    WHERE a.status<>'resolvido' AND a.severity IN ('critico','alerta') ${q.sector ? 'AND e.sector=$1' : ''} ORDER BY CASE a.severity WHEN 'critico' THEN 0 ELSE 1 END`, q.sector ? [q.sector] : []);
  res.json({ kpis, critical });
}));

reportsRouter.get('/condition/:equipmentId', requirePerm('report:view'), ah(async (req, res) => {
  const id = intParam(req.params.equipmentId, 'equipmentId');
  const days = Number(req.query.days) || 30;
  const analysis = await analyzeEquipment(id, days);
  const series = await db.many<any>(`SELECT variable, value, measured_at FROM measurements WHERE equipment_id=$1 AND measured_at >= $2 ORDER BY measured_at, id`,
    [id, new Date(Date.now() - days * 86_400_000).toISOString()]);
  const alerts = await db.many(`SELECT * FROM alerts WHERE equipment_id=$1 AND created_at >= $2 ORDER BY created_at DESC`, [id, new Date(Date.now() - days * 86_400_000).toISOString()]);
  res.json({ analysis, series, alerts });
}));

export const settingsRouter = Router();
const DEFAULT_SETTINGS = { company_name: 'Indústria Demonstrativa Ltda. (fictícia)', company_doc: '', company_address: '', report_footer: 'Documento gerado pela Plataforma de Gestão Inteligente da Manutenção', logo_data: null as string | null, primary_color: '#1e3a5f' };
settingsRouter.get('/', ah(async (_req, res) => {
  const r = await db.one<any>("SELECT value FROM settings WHERE key='company'");
  res.json({ ...DEFAULT_SETTINGS, ...(r?.value ?? {}) });
}));
settingsRouter.put('/', requirePerm('settings:manage'), ah(async (req, res) => {
  const b = parse(z.object({
    company_name: z.string().trim().min(2).max(120), company_doc: z.string().max(40).optional().default(''), company_address: z.string().max(200).optional().default(''),
    report_footer: z.string().max(200).optional().default(''), logo_data: z.string().startsWith('data:image/').max(400_000).nullable().optional(),
    primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1e3a5f'),
  }), req.body);
  await db.many("INSERT INTO settings (key, value) VALUES ('company', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [JSON.stringify(b)]);
  await audit(req.user, 'editar', 'configuracoes', 'company', { company_name: b.company_name });
  res.json(b);
}));

export const auditRouter = Router();
auditRouter.get('/', requirePerm('audit:view'), ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.entity) { p.push(q.entity); w.push(`entity=$${p.length}`); }
  if (q.userId) { p.push(Number(q.userId)); w.push(`user_id=$${p.length}`); }
  if (q.q) { p.push(`%${q.q}%`); w.push(`(action ILIKE $${p.length} OR user_name ILIKE $${p.length} OR details::text ILIKE $${p.length})`); }
  res.json(await db.many(`SELECT * FROM audit_log ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 500`, p));
}));

export const iotRouter = Router();
iotRouter.get('/status', ah(async (_req, res) => { res.json(mqttStatus()); }));
iotRouter.post('/refresh-alerts', requirePerm('alert:manage'), ah(async (_req, res) => { await refreshPreventiveAlerts(); res.json({ ok: true }); }));
