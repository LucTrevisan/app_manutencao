import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { photoUpload, publicPath, removeFile } from '../lib/uploads.js';

export const photosRouter = Router();

export const PHOTO_CATEGORIES = ['geral', 'condicao_operacao', 'componente_danificado', 'vazamento', 'corrosao', 'desgaste', 'painel_eletrico', 'situacao_risco'];

photosRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`p.equipment_id=$${p.length}`); }
  if (q.workOrderId) { p.push(Number(q.workOrderId)); w.push(`p.work_order_id=$${p.length}`); }
  if (q.inspectionId) { p.push(Number(q.inspectionId)); w.push(`p.inspection_id=$${p.length}`); }
  if (q.category) { p.push(q.category); w.push(`p.category=$${p.length}`); }
  res.json(await db.many(`SELECT p.*, u.name AS user_name, e.tag, e.name AS equipment_name FROM photos p
    JOIN equipment e ON e.id=p.equipment_id LEFT JOIN users u ON u.id=p.user_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.taken_at DESC LIMIT 1000`, p));
}));

const meta = z.object({
  equipment_id: z.coerce.number().int().positive('Equipamento obrigatório'),
  inspection_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()).optional(),
  work_order_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()).optional(),
  phase: z.enum(['geral', 'antes', 'depois']).default('geral'),
  category: z.enum(PHOTO_CATEGORIES as [string, ...string[]]).default('geral'),
  caption: z.string().max(300).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
  taken_at: z.string().optional(),
  annotations: z.string().optional(),
});

photosRouter.post('/', requirePerm('inspection:create'), photoUpload.single('photo'), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Nenhuma imagem enviada');
  try {
    const b = parse(meta, req.body);
    const eq = await db.one('SELECT id FROM equipment WHERE id=$1', [b.equipment_id]);
    if (!eq) throw new HttpError(404, 'Equipamento não encontrado');
    let ann: unknown = [];
    if (b.annotations) { try { ann = JSON.parse(b.annotations); } catch { throw new HttpError(400, 'Anotações inválidas'); } }
    const taken = b.taken_at && !isNaN(Date.parse(b.taken_at)) ? new Date(b.taken_at) : new Date();
    const ph = await db.one<any>(`INSERT INTO photos (equipment_id, inspection_id, work_order_id, phase, category, file_path, mime, caption, notes, annotations, taken_at, user_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [b.equipment_id, b.inspection_id ?? null, b.work_order_id ?? null, b.phase, b.category, publicPath('photos', req.file.filename), req.file.mimetype,
        b.caption ?? null, b.notes ?? null, JSON.stringify(ann), taken.toISOString(), req.user!.id]);
    await audit(req.user, 'enviar_foto', 'foto', ph.id, { equipamento: b.equipment_id, categoria: b.category, os: b.work_order_id });
    res.status(201).json({ ...ph, user_name: req.user!.name });
  } catch (e) { removeFile(publicPath('photos', req.file.filename)); throw e; }
}));

photosRouter.patch('/:id', requirePerm('inspection:create'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const b = parse(z.object({
    caption: z.string().max(300).nullable().optional(), notes: z.string().max(4000).nullable().optional(),
    category: z.enum(PHOTO_CATEGORIES as [string, ...string[]]).optional(),
    annotations: z.array(z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), label: z.string().max(120), color: z.string().max(20).optional() })).optional(),
  }), req.body);
  const cur = await db.one<any>('SELECT * FROM photos WHERE id=$1', [id]);
  if (!cur) throw new HttpError(404, 'Foto não encontrada');
  const ph = await db.one<any>('UPDATE photos SET caption=$1, notes=$2, category=$3, annotations=$4 WHERE id=$5 RETURNING *',
    [b.caption !== undefined ? b.caption : cur.caption, b.notes !== undefined ? b.notes : cur.notes, b.category ?? cur.category,
      JSON.stringify(b.annotations ?? cur.annotations), id]);
  await audit(req.user, 'editar', 'foto', id, { anotacoes: b.annotations?.length });
  res.json(ph);
}));

photosRouter.delete('/:id', requirePerm('photo:delete'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const ph = await db.one<any>('DELETE FROM photos WHERE id=$1 RETURNING *', [id]);
  if (!ph) throw new HttpError(404, 'Foto não encontrada');
  removeFile(ph.file_path);
  await audit(req.user, 'excluir', 'foto', id, { equipamento: ph.equipment_id });
  res.json({ ok: true });
}));
