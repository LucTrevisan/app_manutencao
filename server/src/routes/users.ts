import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, intParam, parse } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { ROLES, ROLE_LABELS, ROLE_PERMISSIONS } from '../lib/permissions.js';
import { audit } from '../lib/audit.js';

export const usersRouter = Router();

/** Lista resumida para seleção de responsáveis (qualquer usuário autenticado). */
usersRouter.get('/basic', ah(async (_req, res) => {
  res.json(await db.many("SELECT id, name, role FROM users WHERE active ORDER BY name"));
}));

usersRouter.get('/roles', (_req, res) => {
  res.json(ROLES.map((r) => ({ role: r, label: ROLE_LABELS[r], permissions: ROLE_PERMISSIONS[r] })));
});

usersRouter.get('/', requirePerm('user:manage'), ah(async (_req, res) => {
  res.json(await db.many('SELECT id, name, email, role, active, created_at FROM users ORDER BY name'));
}));

const userSchema = z.object({
  name: z.string().trim().min(3, 'Nome muito curto'),
  email: z.string().trim().email('E-mail inválido'),
  role: z.enum(ROLES),
  active: z.boolean().default(true),
  password: z.string().min(8, 'Senha deve ter ao menos 8 caracteres').optional().or(z.literal('')),
});

usersRouter.post('/', requirePerm('user:manage'), ah(async (req, res) => {
  const b = parse(userSchema, req.body);
  if (!b.password) throw new HttpError(400, 'Senha obrigatória para novo usuário');
  const u = await db.one<any>('INSERT INTO users (name, email, role, active, password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, email, role, active',
    [b.name, b.email.toLowerCase(), b.role, b.active, await bcrypt.hash(b.password, 10)]);
  await audit(req.user, 'criar', 'usuario', u.id, { email: u.email, role: u.role });
  res.status(201).json(u);
}));

usersRouter.put('/:id', requirePerm('user:manage'), ah(async (req, res) => {
  const id = intParam(req.params.id);
  const b = parse(userSchema, req.body);
  if (id === req.user!.id && (b.role !== 'admin' || !b.active)) throw new HttpError(400, 'Você não pode remover seu próprio acesso de administrador');
  const u = await db.one<any>('UPDATE users SET name=$1, email=$2, role=$3, active=$4 WHERE id=$5 RETURNING id, name, email, role, active',
    [b.name, b.email.toLowerCase(), b.role, b.active, id]);
  if (!u) throw new HttpError(404, 'Usuário não encontrado');
  if (b.password) await db.many('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(b.password, 10), id]);
  await audit(req.user, 'editar', 'usuario', id, { role: b.role, active: b.active, senha_redefinida: !!b.password });
  res.json(u);
}));
