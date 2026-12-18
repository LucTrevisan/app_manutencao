import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resolve = (p: string) => (path.isAbsolute(p) ? p : path.resolve(root, p));

export const config = {
  port: Number(process.env.PORT || 3001),
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  databaseUrl: process.env.DATABASE_URL || '',
  dataDir: resolve(process.env.DATA_DIR || './data/pg'),
  uploadDir: resolve(process.env.UPLOAD_DIR || './uploads'),
  mqtt: {
    embedded: (process.env.MQTT_EMBEDDED ?? 'true') === 'true',
    port: Number(process.env.MQTT_PORT || 1883),
    wsPort: Number(process.env.MQTT_WS_PORT || 8883),
    url: process.env.MQTT_URL || '',
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    prefix: process.env.MQTT_TOPIC_PREFIX || 'cmms',
  },
  corsOrigin: process.env.CORS_ORIGIN || '*',
  clientDist: path.resolve(root, '../client/dist'),
  root,
};

if (config.jwtSecret === 'dev-secret-change-me' || config.jwtSecret.startsWith('troque')) {
  console.warn('[config] JWT_SECRET padrão em uso — defina um segredo próprio em produção.');
}
