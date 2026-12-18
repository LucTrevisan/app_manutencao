import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { insertMeasurements } from '../services/measurements.js';
import { movingAverage, linreg, trendWindow } from '../services/analytics.js';
import { normalizeVariable } from '../services/variables.js';

export const measurementsRouter = Router();

measurementsRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const equipmentId = Number(q.equipmentId);
  if (!equipmentId) throw new HttpError(400, 'Informe equipmentId');
  const p: unknown[] = [equipmentId]; const w = ['equipment_id=$1'];
  if (q.variable) { p.push(q.variable); w.push(`variable=$${p.length}`); }
  const from = q.from ? new Date(q.from) : new Date(Date.now() - (Number(q.days) || 30) * 86_400_000);
  p.push(from.toISOString()); w.push(`measured_at >= $${p.length}`);
  if (q.to) { p.push(new Date(q.to).toISOString()); w.push(`measured_at <= $${p.length}`); }
  const rows = await db.many<any>(`SELECT id, variable, value, unit, source, measured_at FROM measurements WHERE ${w.join(' AND ')} ORDER BY measured_at LIMIT 20000`, p);
  res.json(rows);
}));

/** Série enriquecida p/ gráfico: valores, média móvel e reta de tendência. */
measurementsRouter.get('/series', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const equipmentId = Number(q.equipmentId), variable = q.variable;
  if (!equipmentId || !variable) throw new HttpError(400, 'Informe equipmentId e variable');
  const days = Math.min(365, Number(q.days) || 30);
  const rows = await db.many<any>('SELECT value, measured_at, source FROM measurements WHERE equipment_id=$1 AND variable=$2 AND measured_at >= $3 ORDER BY measured_at, id',
    [equipmentId, variable, new Date(Date.now() - days * 86_400_000).toISOString()]);
  const pts = rows.map((r) => ({ t: new Date(r.measured_at).getTime(), v: r.value }));
  const ma = movingAverage(pts);
  const recent = trendWindow(pts);
  const lr = recent.length >= 8 ? linreg(recent) : null;
  const limits = await db.one('SELECT * FROM sensor_limits WHERE equipment_id=$1 AND variable=$2', [equipmentId, variable]);
  res.json({
    limits,
    trend: lr ? { slopePerDay: lr.slope, r2: lr.r2, fromT: recent[0].t } : null,
    points: pts.map((p, i) => ({
      t: p.t, value: p.v, ma: ma[i] != null ? Number(ma[i]!.toFixed(3)) : null,
      trend: lr && p.t >= recent[0].t ? Number((lr.intercept + lr.slope * ((p.t - recent[0].t) / 86_400_000)).toFixed(3)) : null,
      source: rows[i].source,
    })),
  });
}));

const itemSchema = z.object({
  equipment_id: z.coerce.number().int().positive(),
  variable: z.string().min(1),
  value: z.coerce.number().finite('Valor inválido'),
  measured_at: z.string().optional(),
});

measurementsRouter.post('/', requirePerm('measurement:create'), ah(async (req, res) => {
  const items = parse(z.union([itemSchema, z.array(itemSchema).min(1).max(5000)]), req.body);
  const list = Array.isArray(items) ? items : [items];
  const r = await insertMeasurements(list, 'manual', req.user!.id);
  await audit(req.user, 'registrar_medicoes', 'medicao', null, { quantidade: r.inserted, equipamentos: [...new Set(list.map((i) => i.equipment_id))] });
  res.status(201).json(r);
}));

/**
 * Importação CSV. Colunas aceitas (cabeçalho obrigatório, separador , ou ;):
 *   data_hora, tag|equipment_id, variavel, valor
 * ou formato largo: data_hora, tag, temperatura, vibracao, corrente, ...
 */
measurementsRouter.post('/import-csv', requirePerm('measurement:create'), ah(async (req, res) => {
  const { csv, equipment_id } = parse(z.object({ csv: z.string().min(5, 'CSV vazio').max(10_000_000), equipment_id: z.coerce.number().int().optional() }), req.body);
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new HttpError(400, 'CSV precisa de cabeçalho e ao menos uma linha');
  const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const header = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iTime = idx(['data_hora', 'datahora', 'timestamp', 'data', 'measured_at', 'datetime']);
  const iTag = idx(['tag', 'equipamento']);
  const iEq = idx(['equipment_id', 'id_equipamento']);
  const iVar = idx(['variavel', 'variável', 'variable']);
  const iVal = idx(['valor', 'value']);
  const tags = await db.many<{ id: number; tag: string }>('SELECT id, tag FROM equipment');
  const tagMap = new Map(tags.map((t) => [t.tag.toUpperCase(), t.id]));
  const wideCols = header.map((h, i) => ({ i, v: normalizeVariable(h) })).filter((c) => c.v && c.i !== iVar && c.i !== iVal);
  const items: { equipment_id: number; variable: string; value: number; measured_at?: string }[] = [];
  const errors: string[] = [];
  const parseNum = (s: string) => {
    if (!s || !s.trim()) return NaN;
    const t = s.trim().replace(/"/g, '').replace(/\s/g, '');
    return Number(sep === ';' ? t.replace(',', '.') : t);
  };
  const parseDate = (s: string) => {
    s = s.trim().replace(/"/g, '');
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})[ T]?(\d{2}:\d{2}(?::\d{2})?)?$/);
    if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T${br[4] ?? '00:00'}`).toISOString();
    const d = new Date(s); return isNaN(d.getTime()) ? null : d.toISOString();
  };
  for (let n = 1; n < lines.length; n++) {
    const c = lines[n].split(sep);
    let eq = equipment_id;
    if (iEq >= 0 && c[iEq]?.trim()) eq = Number(c[iEq]);
    else if (iTag >= 0 && c[iTag]?.trim()) eq = tagMap.get(c[iTag].trim().replace(/"/g, '').toUpperCase());
    if (!eq) { errors.push(`linha ${n + 1}: equipamento não identificado`); continue; }
    const when = iTime >= 0 ? parseDate(c[iTime] ?? '') : undefined;
    if (iTime >= 0 && !when) { errors.push(`linha ${n + 1}: data inválida`); continue; }
    if (iVar >= 0 && iVal >= 0) {
      const v = parseNum(c[iVal] ?? '');
      if (!Number.isFinite(v)) { errors.push(`linha ${n + 1}: valor inválido`); continue; }
      items.push({ equipment_id: eq, variable: (c[iVar] ?? '').trim().replace(/"/g, ''), value: v, measured_at: when ?? undefined });
    } else if (wideCols.length) {
      for (const wc of wideCols) {
        const raw = c[wc.i]; if (raw == null || raw.trim() === '') continue;
        const v = parseNum(raw);
        if (Number.isFinite(v)) items.push({ equipment_id: eq, variable: wc.v!, value: v, measured_at: when ?? undefined });
        else errors.push(`linha ${n + 1}: valor inválido em ${header[wc.i]}`);
      }
    } else throw new HttpError(400, 'Cabeçalho não reconhecido. Use: data_hora;tag;variavel;valor  ou  data_hora;tag;temperatura;vibracao;...');
  }
  if (!items.length) throw new HttpError(400, 'Nenhuma medição válida no arquivo', errors.slice(0, 30));
  const r = await insertMeasurements(items, 'csv', req.user!.id);
  await audit(req.user, 'importar_csv', 'medicao', null, { linhas: lines.length - 1, inseridas: r.inserted, erros: errors.length + r.rejected.length });
  res.status(201).json({ inserted: r.inserted, errors: [...errors, ...r.rejected.map((x) => `item ${x.index + 1}: ${x.reason}`)].slice(0, 50) });
}));

measurementsRouter.get('/export.csv', ah(async (req, res) => {
  const equipmentId = Number(req.query.equipmentId);
  if (!equipmentId) throw new HttpError(400, 'Informe equipmentId');
  const rows = await db.many<any>(`SELECT m.measured_at, e.tag, m.variable, m.value, m.unit, m.source FROM measurements m JOIN equipment e ON e.id=m.equipment_id
    WHERE m.equipment_id=$1 ORDER BY m.measured_at`, [equipmentId]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="medicoes-${rows[0]?.tag ?? equipmentId}.csv"`);
  res.send('﻿data_hora;tag;variavel;valor;unidade;origem\n' + rows.map((r) => [new Date(r.measured_at).toISOString(), r.tag, r.variable, String(r.value).replace('.', ','), r.unit, r.source].join(';')).join('\n'));
}));
