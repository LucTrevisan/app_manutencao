import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import cors from 'cors';
import { config } from './config.js';
import { db, initDb } from './db/index.js';
import { authenticate } from './lib/auth.js';
import { ah, errorHandler, HttpError } from './lib/http.js';
import { sseHandler } from './lib/events.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { equipmentRouter } from './routes/equipment.js';
import { measurementsRouter } from './routes/measurements.js';
import { inspectionsRouter } from './routes/inspections.js';
import { photosRouter } from './routes/photos.js';
import { workOrdersRouter } from './routes/workorders.js';
import { plansRouter } from './routes/plans.js';
import { documentsRouter } from './routes/documents.js';
import { alertsRouter, auditRouter, dashboardRouter, iotRouter, reportsRouter, settingsRouter } from './routes/misc.js';
import { ingestHttp, startMqtt, stopMqtt } from './services/mqtt.js';
import { refreshPreventiveAlerts } from './services/preventive.js';
import { seedIfEmpty } from './db/seed.js';

async function main() {
  await initDb();
  await seedIfEmpty();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cors({ origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '12mb' }));
  app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); next(); });

  // Arquivos enviados (nomes aleatórios, não enumeráveis)
  app.use('/uploads', express.static(config.uploadDir, {
    maxAge: '7d', fallthrough: false,
    // impede execução de scripts embutidos (ex.: SVG malicioso) quando abertos diretamente
    setHeaders: (res, filePath) => !filePath.toLowerCase().endsWith('.pdf') && res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"),
  }));

  const api = Router();
  api.get('/health', ah(async (_req, res) => { await db.many('SELECT 1'); res.json({ ok: true, db: db.kind, time: new Date().toISOString() }); }));
  api.use('/auth', authRouter);

  // Ingestão HTTP de dispositivos IoT (ESP32) com chave de dispositivo
  api.post('/iot/ingest/:tag', ah(async (req, res) => {
    if (!process.env.DEVICE_KEY || req.header('x-device-key') !== process.env.DEVICE_KEY) throw new HttpError(401, 'Chave de dispositivo inválida');
    const n = await ingestHttp(String(req.params.tag), req.body);
    if (!n) throw new HttpError(400, 'Nenhuma variável válida (TAG desconhecida ou payload inválido)');
    res.status(202).json({ accepted: n });
  }));

  api.use(authenticate);
  api.get('/events', (_req, res) => sseHandler(res));
  api.use('/users', usersRouter);
  api.use('/equipment', equipmentRouter);
  api.use('/measurements', measurementsRouter);
  api.use('/inspections', inspectionsRouter);
  api.use('/photos', photosRouter);
  api.use('/work-orders', workOrdersRouter);
  api.use('/plans', plansRouter);
  api.use('/documents', documentsRouter);
  api.use('/alerts', alertsRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/reports', reportsRouter);
  api.use('/settings', settingsRouter);
  api.use('/audit', auditRouter);
  api.use('/iot', iotRouter);
  api.use((_req, _res, next) => next(new HttpError(404, 'Rota não encontrada')));
  app.use('/api', api);

  // Frontend compilado (produção)
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|uploads).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }
  app.use(errorHandler);

  const server = app.listen(config.port, () => console.log(`[api] http://localhost:${config.port}`));
  await startMqtt();
  await refreshPreventiveAlerts().catch((e) => console.error('[preventiva]', e));
  const timer = setInterval(() => refreshPreventiveAlerts().catch((e) => console.error('[preventiva]', e)), 15 * 60_000);

  const shutdown = async () => {
    clearInterval(timer); server.close(); await stopMqtt(); await db.close(); process.exit(0);
  };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}

main().catch((e) => { console.error('[fatal]', e); process.exit(1); });
