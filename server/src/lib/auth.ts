import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { can, type Permission, type Role } from './permissions.js';
import { HttpError } from './http.js';

export interface AuthUser { id: number; name: string; email: string; role: Role }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}

export const signToken = (u: AuthUser) =>
  jwt.sign({ sub: u.id, role: u.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn as any });

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : (req.query.token as string | undefined);
    if (!token) throw new HttpError(401, 'Autenticação necessária');
    let payload: any;
    try { payload = jwt.verify(token, config.jwtSecret); } catch { throw new HttpError(401, 'Sessão expirada ou inválida'); }
    const user = await db.one<AuthUser & { active: boolean }>(
      'SELECT id, name, email, role, active FROM users WHERE id = $1', [Number(payload.sub)]);
    if (!user || !user.active) throw new HttpError(401, 'Usuário inativo ou inexistente');
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    next();
  } catch (e) { next(e); }
}

export const requirePerm = (...perms: Permission[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new HttpError(401, 'Autenticação necessária'));
  if (!perms.every((p) => can(req.user!.role, p))) return next(new HttpError(403, 'Seu perfil não possui permissão para esta operação'));
  next();
};
