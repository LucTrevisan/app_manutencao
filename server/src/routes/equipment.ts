import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit, diff } from '../lib/audit.js';
import { analyzeEquipment, syncPredictiveAlerts } from '../services/analytics.js';
import { VARIABLE_KEYS, variableInfo } from '../services/variables.js';
import { planState } from '../services/preventive.js';

export const equipmentRouter = Router();

const num = z.preprocess((v) => (v === '' || v === null || v === undefined ? null : Number(v)), z.number().finite('Número inválido').nullable());
const str = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().trim().nullable());
const dateStr = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Data inválida').nullable());

export const equipmentSchema = z.object({
  asset_code: z.string().trim().min(1, 'Código patrimonial obrigatório'),
  tag: z.string().trim().min(2, 'TAG obrigatória').regex(/^[A-Za-z0-9._\-\/]+$/, 'TAG deve conter apenas letras, números e - _ . /'),
  name: z.string().trim().min(3, 'Nome obrigatório'),
  category: z.string().trim().min(2, 'Categoria obrigatória'),
  manufacturer: str, model: str, serial_number: str,
  manufacture_year: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(1900, 'Ano inválido').max(new Date().getFullYear() + 1, 'Ano inválido').nullable()),
  location: str, sector: str,
  technician_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()),
  power_kw: num, voltage_v: num, current_a: num, rpm: num, temp_normal_c: num, pressure_bar: num, vibration_ref_mms: num,
  operating_hours: z.preprocess((v) => (v === '' || v == null ? 0 : Number(v)), z.number().min(0, 'Horas não podem ser negativas')),
  installed_at: dateStr,
  useful_life_years: num,
  status: z.enum(['operacao', 'manutencao', 'parado', 'desativado']).default('operacao'),
  model_kind: z.enum(['motor', 'bomba', 'compressor', 'redutor', 'ventilador', 'esteira', 'generico']).default('generico'),
  notes: str,
});
const FIELDS = Object.keys(equipmentSchema.shape) as (keyof z.infer<typeof equipmentSchema>)[];

equipmentRouter.get('/', ah(async (req, res) => {
  const { q, sector, category, status, condition } = req.query as Record<string, string | undefined>;
  const p: unknown[] = []; const w: string[] = [];
  if (q) { p.push(`%${q}%`); w.push(`(e.name ILIKE $${p.length} OR e.tag ILIKE $${p.length} OR e.asset_code ILIKE $${p.length} OR e.manufacturer ILIKE $${p.length})`); }
  if (sector) { p.push(sector); w.push(`e.sector = $${p.length}`); }
  if (category) { p.push(category); w.push(`e.category = $${p.length}`); }
  if (status) { p.push(status); w.push(`e.status = $${p.length}`); }
  const rows = await db.many<any>(`
    SELECT e.*, u.name AS technician_name,
      (SELECT COUNT(*) FROM alerts a WHERE a.equipment_id=e.id AND a.status<>'resolvido')::int AS active_alerts,
      (SELECT MAX(CASE a.severity WHEN 'critico' THEN 3 WHEN 'alerta' THEN 2 WHEN 'atencao' THEN 1 END) FROM alerts a WHERE a.equipment_id=e.id AND a.status<>'resolvido') AS alert_level,
      (SELECT COUNT(*) FROM work_orders o WHERE o.equipment_id=e.id AND o.status NOT IN ('concluida','cancelada'))::int AS open_orders
    FROM equipment e LEFT JOIN users u ON u.id = e.technician_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY e.tag`, p);
  const levels = ['normal', 'atencao', 'alerta', 'critico'];
  const out = rows.map((r) => ({ ...r, condition: levels[r.alert_level ?? 0] }));
  res.json(condition ? out.filter((r) => r.condition === condition) : out);
}));

equipmentRouter.get('/meta', ah(async (_req, res) => {
  const sectors = await db.many<{ sector: string }>('SELECT DISTINCT sector FROM equipment WHERE sector IS NOT NULL ORDER BY sector');
  const categories = await db.many<{ category: string }>('SELECT DISTINCT category FROM equipment ORDER BY category');
  res.json({ sectors: sectors.map((s) => s.sector), categories: categories.map((c) => c.category), variables: VARIABLE_KEYS.map((k) => ({ key: k, ...variableInfo(k) })) });
}));

/** Resolução por TAG / código / id (QR Code). */
equipmentRouter.get('/lookup/:code', ah(async (req, res) => {
  const code = decodeURIComponent(String(req.params.code)).trim();
  const m = code.match(/(?:equip(?:amento)?[:/=])?([A-Za-z0-9._\-\/]+)$/i);
  const c = m ? m[1] : code;
  const row = await db.one<any>('SELECT id, tag, name FROM equipment WHERE upper(tag)=upper($1) OR upper(asset_code)=upper($1) OR id::text=$1', [c]);
  if (!row) throw new HttpError(404, `Nenhum equipamento encontrado para "${code}"`);
  res.json(row);
}));

equipmentRouter.get('/:id', ah(async (req, res) => {
  const id = intParam(req.params.id);
  const e = await db.one<any>('SELECT e.*, u.name AS technician_name FROM equipment e LEFT JOIN users u ON u.id=e.technician_id WHERE e.id=$1', [id]);
  if (!e) throw new HttpError(404, 'Equipamento não encontrado');
  const [limits, plans, alerts, counts, latest] = await Promise.all([
    db.many('SELECT * FROM sensor_limits WHERE equipment_id=$1 ORDER BY variable', [id]),
    db.many<any>('SELECT p.*, u.name AS responsible_name FROM maintenance_plans p LEFT JOIN users u ON u.id=p.responsible_id WHERE p.equipment_id=$1 ORDER BY p.title', [id]),
    db.many("SELECT * FROM alerts WHERE equipment_id=$1 AND status<>'resolvido' ORDER BY created_at DESC", [id]),
    db.one<any>(`SELECT
        (SELECT COUNT(*) FROM work_orders WHERE equipment_id=$1)::int AS orders,
        (SELECT COUNT(*) FROM inspections WHERE equipment_id=$1)::int AS inspections,
        (SELECT COUNT(*) FROM photos WHERE equipment_id=$1)::int AS photos,
        (SELECT COUNT(*) FROM documents WHERE equipment_id=$1)::int AS documents,
        (SELECT COUNT(*) FROM measurements WHERE equipment_id=$1)::int AS measurements`, [id]),
    db.many(`SELECT DISTINCT ON (variable) variable, value, unit, measured_at, source FROM measurements WHERE equipment_id=$1 ORDER BY variable, measured_at DESC, id DESC`, [id]),
  ]);
  res.json({ ...e, limits, alerts, counts, latest, plans: plans.map((p) => ({ ...p, ...planState(p, e.operating_hours) })) });
}));

/** Linha do tempo técnica consolidada: OS, inspeções, fotos, documentos, alertas e auditoria. */
equipmentRouter.get('/:id/history', ah(async (req, res) => {
  const id = intParam(req.params.id);
  const rows = await db.many<any>(`
    SELECT 'os' AS kind, w.id, w.opened_at AS at, w.number || ' — ' || w.type AS title, w.description AS detail, w.status AS status, u.name AS user_name FROM work_orders w LEFT JOIN users u ON u.id=w.opened_by WHERE w.equipment_id=$1
    UNION ALL SELECT 'os_concluida', w.id, w.completed_at, w.number || ' concluída', COALESCE(w.procedures, w.diagnosis), w.status, w.signed_by_name FROM work_orders w WHERE w.equipment_id=$1 AND w.completed_at IS NOT NULL
    UNION ALL SELECT 'inspecao', i.id, i.performed_at, 'Inspeção técnica', i.summary, i.condition, u.name FROM inspections i LEFT JOIN users u ON u.id=i.inspector_id WHERE i.equipment_id=$1
    UNION ALL SELECT 'alerta', a.id, a.created_at, 'Alerta ' || a.source, a.message, a.severity, NULL FROM alerts a WHERE a.equipment_id=$1
    UNION ALL SELECT 'documento', d.id, d.created_at, 'Documento: ' || d.title, d.doc_type, NULL, u.name FROM documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.equipment_id=$1
    UNION ALL SELECT 'auditoria', l.id::int, l.created_at, l.action || ' ' || l.entity, l.details::text, NULL, l.user_name FROM audit_log l WHERE l.entity='equipamento' AND l.entity_id=$1::text
    ORDER BY at DESC LIMIT 300`, [id]);
  res.json(rows);
}));

equipmentRouter.get('/:id/analysis', ah(async (req, res) => {
  const id = intParam(req.params.id);
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 90));
  res.json(await analyzeEquipment(id, days));
}));

equipmentRouter.post('/', requirePerm('equipment:create'), ah(async (req, res) => {
  const b = parse(equipmentSchema, req.body);
  const cols = FIELDS.join(', ');
  const vals = FIELDS.map((_, i) => `$${i + 1}`).join(', ');
  const e = await db.one<any>(`INSERT INTO equipment (${cols}) VALUES (${vals}) RETURNING *`, FIELDS.map((f) => b[f] ?? null));
  // limites padrão a partir dos dados nominais (podem ser ajustados depois)
  await applyDefaultLimits(e);
  await audit(req.user, 'criar', 'equipamento', e.id, { tag: e.tag, nome: e.name });
  res.status(201).json(e);
}));

equipmentRouter.put('/:id', requirePerm('equipment:edit'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const before = await db.one<any>('SELECT * FROM equipment WHERE id=$1', [id]);
  if (!before) throw new HttpError(404, 'Equipamento não encontrado');
  const b = parse(equipmentSchema, req.body);
  const sets = FIELDS.map((f, i) => `${f}=$${i + 1}`).join(', ');
  const e = await db.one<any>(`UPDATE equipment SET ${sets}, updated_at=now() WHERE id=$${FIELDS.length + 1} RETURNING *`, [...FIELDS.map((f) => b[f] ?? null), id]);
  const changes = diff(Object.fromEntries(FIELDS.map((f) => [f, f === 'installed_at' && before[f] ? new Date(before[f]).toISOString().slice(0, 10) : before[f]])), b);
  if (Object.keys(changes).length) await audit(req.user, 'editar', 'equipamento', id, changes);
  res.json(e);
}));

equipmentRouter.patch('/:id/status', requirePerm('equipment:edit'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const { status } = parse(z.object({ status: z.enum(['operacao', 'manutencao', 'parado', 'desativado']) }), req.body);
  const e = await db.one<any>('UPDATE equipment SET status=$1, updated_at=now() WHERE id=$2 RETURNING id, tag, status', [status, id]);
  if (!e) throw new HttpError(404, 'Equipamento não encontrado');
  if (status === 'desativado') await db.many("UPDATE alerts SET status='resolvido', resolved_at=now() WHERE equipment_id=$1 AND status<>'resolvido'", [id]);
  await audit(req.user, status === 'desativado' ? 'desativar' : 'alterar_status', 'equipamento', id, { status });
  res.json(e);
}));

/** Exclusão definitiva só é permitida sem histórico técnico — caso contrário, desative. */
equipmentRouter.delete('/:id', requirePerm('equipment:delete'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const c = await db.one<any>(`SELECT
    (SELECT COUNT(*) FROM work_orders WHERE equipment_id=$1)::int + (SELECT COUNT(*) FROM inspections WHERE equipment_id=$1)::int +
    (SELECT COUNT(*) FROM measurements WHERE equipment_id=$1)::int + (SELECT COUNT(*) FROM photos WHERE equipment_id=$1)::int AS n`, [id]);
  if (c!.n > 0) throw new HttpError(409, `Equipamento possui ${c!.n} registro(s) de histórico técnico. Para preservar a rastreabilidade, utilize "Desativar".`);
  const e = await db.one<any>('DELETE FROM equipment WHERE id=$1 RETURNING id, tag, name', [id]);
  if (!e) throw new HttpError(404, 'Equipamento não encontrado');
  await audit(req.user, 'excluir', 'equipamento', id, { tag: e.tag, nome: e.name });
  res.json({ ok: true });
}));

// ---------- limites de operação ----------
const limitSchema = z.object({
  variable: z.enum(VARIABLE_KEYS as [string, ...string[]]),
  warn_low: num, warn_high: num, alarm_low: num, alarm_high: num,
}).refine((l) => !(l.warn_high != null && l.alarm_high != null && l.alarm_high < l.warn_high), { message: 'Limite de alarme superior deve ser ≥ limite de alerta superior', path: ['alarm_high'] })
  .refine((l) => !(l.warn_low != null && l.alarm_low != null && l.alarm_low > l.warn_low), { message: 'Limite de alarme inferior deve ser ≤ limite de alerta inferior', path: ['alarm_low'] });

equipmentRouter.put('/:id/limits', requirePerm('limits:manage'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const list = parse(z.array(limitSchema), req.body);
  await db.tx(async (q) => {
    await q('DELETE FROM sensor_limits WHERE equipment_id=$1', [id]);
    for (const l of list) {
      if ([l.warn_low, l.warn_high, l.alarm_low, l.alarm_high].every((x) => x == null)) continue;
      await q('INSERT INTO sensor_limits (equipment_id, variable, unit, warn_low, warn_high, alarm_low, alarm_high) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, l.variable, variableInfo(l.variable).unit, l.warn_low, l.warn_high, l.alarm_low, l.alarm_high]);
    }
  });
  await audit(req.user, 'configurar_limites', 'equipamento', id, list);
  const a = await analyzeEquipment(id);
  await syncPredictiveAlerts(a);
  res.json(await db.many('SELECT * FROM sensor_limits WHERE equipment_id=$1 ORDER BY variable', [id]));
}));

export async function applyDefaultLimits(e: any) {
  const defs: [string, number | null, number | null, number | null, number | null][] = [];
  if (e.temp_normal_c) defs.push(['temperatura', null, e.temp_normal_c * 1.15, null, e.temp_normal_c * 1.3]);
  if (e.vibration_ref_mms) defs.push(['vibracao', null, Math.max(e.vibration_ref_mms * 1.6, 2.8), null, Math.max(e.vibration_ref_mms * 2.5, 4.5)]);
  if (e.current_a) defs.push(['corrente', e.current_a * 0.3, e.current_a * 1.0, null, e.current_a * 1.15]);
  if (e.voltage_v) defs.push(['tensao', e.voltage_v * 0.93, e.voltage_v * 1.07, e.voltage_v * 0.9, e.voltage_v * 1.1]);
  if (e.pressure_bar) defs.push(['pressao', e.pressure_bar * 0.8, e.pressure_bar * 1.1, e.pressure_bar * 0.65, e.pressure_bar * 1.2]);
  if (e.rpm) defs.push(['rotacao', e.rpm * 0.95, e.rpm * 1.03, e.rpm * 0.9, e.rpm * 1.05]);
  const r = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
  for (const [v, wl, wh, al, ah2] of defs)
    await db.many('INSERT INTO sensor_limits (equipment_id, variable, unit, warn_low, warn_high, alarm_low, alarm_high) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (equipment_id, variable) DO NOTHING',
      [e.id, v, variableInfo(v).unit, r(wl), r(wh), r(al), r(ah2)]);
}
