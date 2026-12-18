import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from './http.js';

for (const sub of ['photos', 'documents']) fs.mkdirSync(path.join(config.uploadDir, sub), { recursive: true });

const storage = (sub: string) => multer.diskStorage({
  destination: path.join(config.uploadDir, sub),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase().slice(0, 8)}`),
});

const IMAGE = /^image\/(jpeg|png|webp|gif|svg\+xml|heic|heif)$/;
export const photoUpload = multer({
  storage: storage('photos'),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, f, cb) => IMAGE.test(f.mimetype) ? cb(null, true) : cb(new HttpError(400, 'Formato de imagem não suportado') as any),
});

const DOC_EXT = /\.(pdf|png|jpe?g|webp|svg|dwg|dxf|docx?|xlsx?|csv|txt|glb|gltf|zip)$/i;
export const docUpload = multer({
  storage: storage('documents'),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (_req, f, cb) => DOC_EXT.test(f.originalname) ? cb(null, true) : cb(new HttpError(400, 'Tipo de arquivo não permitido') as any),
});

export const publicPath = (sub: 'photos' | 'documents', filename: string) => `/uploads/${sub}/${filename}`;

export function removeFile(publicUrl: string) {
  if (!publicUrl?.startsWith('/uploads/')) return;
  const abs = path.join(config.uploadDir, publicUrl.replace('/uploads/', ''));
  if (abs.startsWith(config.uploadDir)) fs.rm(abs, { force: true }, () => undefined);
}
