import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z, ZodError, type ZodTypeAny } from 'zod';

z.config(z.locales.pt());

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw r.error;
  return r.data;
}

export const intParam = (v: unknown, name = 'id') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Parâmetro ${name} inválido`);
  return n;
};

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Dados inválidos',
      fields: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err?.code === '23505') return res.status(409).json({ error: 'Registro duplicado: ' + (err.detail || 'valor já existe') });
  if (err?.code === '23503') return res.status(409).json({ error: 'Operação viola integridade referencial' });
  if (err?.name === 'MulterError') return res.status(400).json({ error: 'Upload: ' + err.message });
  console.error('[erro]', err);
  res.status(500).json({ error: 'Erro interno do servidor' });
}
