import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { docUpload, publicPath, removeFile } from '../lib/uploads.js';

export const documentsRouter = Router();
export const DOC_TYPES = ['manual', 'desenho', 'diagrama', 'procedimento', 'lubrificacao', 'ficha', 'norma', 'checklist', 'certificado', 'modelo3d', 'outro'] as const;

documentsRouter.get('/', ah(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.equipmentId) { p.push(Number(q.equipmentId)); w.push(`d.equipment_id=$${p.length}`); }
  if (q.workOrderId) { p.push(Number(q.workOrderId)); w.push(`d.work_order_id=$${p.length}`); }
  if (q.type) { p.push(q.type); w.push(`d.doc_type=$${p.length}`); }
  if (q.q) { p.push(`%${q.q}%`); w.push(`(d.title ILIKE $${p.length} OR d.original_name ILIKE $${p.length})`); }
  res.json(await db.many(`SELECT d.*, e.tag, e.name AS equipment_name, w.number AS order_number, u.name AS uploaded_by_name
    FROM documents d LEFT JOIN equipment e ON e.id=d.equipment_id LEFT JOIN work_orders w ON w.id=d.work_order_id LEFT JOIN users u ON u.id=d.uploaded_by
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY d.created_at DESC`, p));
}));

const meta = z.object({
  title: z.string().trim().min(2, 'Título obrigatório'),
  doc_type: z.enum(DOC_TYPES),
  equipment_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()),
  work_order_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().nullable()),
});

documentsRouter.post('/', requirePerm('doc:upload'), docUpload.single('file'), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Nenhum arquivo enviado');
  try {
    const b = parse(meta, req.body);
    if (!b.equipment_id && !b.work_order_id && b.doc_type !== 'norma') throw new HttpError(400, 'Relacione o documento a um equipamento ou OS (exceto normas gerais)');
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const d = await db.one<any>(`INSERT INTO documents (equipment_id, work_order_id, title, doc_type, file_path, original_name, mime, size, uploaded_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [b.equipment_id, b.work_order_id, b.title, b.doc_type, publicPath('documents', req.file.filename), name, req.file.mimetype, req.file.size, req.user!.id]);
    await audit(req.user, 'enviar', 'documento', d.id, { titulo: d.title, tipo: d.doc_type, equipamento: b.equipment_id, os: b.work_order_id });
    res.status(201).json(d);
  } catch (e) { removeFile(publicPath('documents', req.file.filename)); throw e; }
}));

documentsRouter.patch('/:id', requirePerm('doc:upload'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const b = parse(z.object({ work_order_id: z.number().int().nullable() }), req.body);
  const d = await db.one<any>('UPDATE documents SET work_order_id=$1 WHERE id=$2 RETURNING *', [b.work_order_id, id]);
  if (!d) throw new HttpError(404, 'Documento não encontrado');
  await audit(req.user, 'vincular', 'documento', id, b);
  res.json(d);
}));

documentsRouter.delete('/:id', requirePerm('doc:delete'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const d = await db.one<any>('DELETE FROM documents WHERE id=$1 RETURNING *', [id]);
  if (!d) throw new HttpError(404, 'Documento não encontrado');
  removeFile(d.file_path);
  await audit(req.user, 'excluir', 'documento', id, { titulo: d.title });
  res.json({ ok: true });
}));
