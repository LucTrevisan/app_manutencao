import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, HttpError, parse } from '../lib/http.js';
import { authenticate, signToken } from '../lib/auth.js';
import { ROLE_PERMISSIONS, ROLE_LABELS } from '../lib/permissions.js';
import { audit } from '../lib/audit.js';

export const authRouter = Router();

// Proteção simples contra força bruta: 8 tentativas / 10 min por IP+email
const attempts = new Map<string, { n: number; until: number }>();

authRouter.post('/login', ah(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email('E-mail inválido'), password: z.string().min(1, 'Informe a senha') }), req.body);
  const key = `${req.ip}|${email.toLowerCase()}`;
  const a = attempts.get(key);
  if (a && a.n >= 8 && a.until > Date.now()) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
  const user = await db.one<any>('SELECT * FROM users WHERE lower(email)=lower($1)', [email]);
  if (!user || !user.active || !(await bcrypt.compare(password, user.password_hash))) {
    attempts.set(key, { n: (a && a.until > Date.now() ? a.n : 0) + 1, until: Date.now() + 10 * 60_000 });
    throw new HttpError(401, 'E-mail ou senha incorretos');
  }
  attempts.delete(key);
  const u = { id: user.id, name: user.name, email: user.email, role: user.role };
  await audit(u, 'login', 'usuario', u.id);
  res.json({ token: signToken(u), user: { ...u, roleLabel: ROLE_LABELS[u.role as keyof typeof ROLE_LABELS], permissions: ROLE_PERMISSIONS[u.role as keyof typeof ROLE_PERMISSIONS] } });
}));

authRouter.get('/me', authenticate, ah(async (req, res) => {
  const u = req.user!;
  res.json({ ...u, roleLabel: ROLE_LABELS[u.role], permissions: ROLE_PERMISSIONS[u.role] });
}));

authRouter.post('/change-password', authenticate, ah(async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string(), next: z.string().min(8, 'A nova senha deve ter ao menos 8 caracteres') }), req.body);
  const row = await db.one<any>('SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
  if (!row || !(await bcrypt.compare(current, row.password_hash))) throw new HttpError(400, 'Senha atual incorreta');
  await db.many('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(next, 10), req.user!.id]);
  await audit(req.user, 'alterar_senha', 'usuario', req.user!.id);
  res.json({ ok: true });
}));
