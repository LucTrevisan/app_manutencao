/**
 * Integração IoT via MQTT.
 * Tópicos (TAG = TAG industrial do equipamento, ex.: MOT-101):
 *   {prefix}/{TAG}/telemetry   payload JSON: {"temperatura":61.2,"vibracao":2.1,"corrente":18.4,"ts":"2026-12-17T10:00:00Z"}
 *   {prefix}/{TAG}/{variavel}  payload numérico: "61.2"  (ou JSON {"value":61.2,"ts":...})
 * Por padrão sobe um broker embarcado (Aedes) na porta MQTT_PORT; com MQTT_URL conecta a broker externo (Mosquitto, EMQX, HiveMQ...).
 */
import net from 'node:net';
import mqtt, { type MqttClient } from 'mqtt';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { insertMeasurements, type MeasurementInput } from './measurements.js';
import { normalizeVariable } from './variables.js';

const state = {
  enabled: false, brokerUrl: '', embedded: false, connected: false,
  messages: 0, accepted: 0, rejected: 0, lastMessageAt: null as string | null, lastTopic: null as string | null,
  lastError: null as string | null, topics: [] as string[],
};
let client: MqttClient | null = null;
let tagCache = new Map<string, number>();
let tagCacheAt = 0;
const buffer: MeasurementInput[] = [];
let flushTimer: NodeJS.Timeout | null = null;

export const mqttStatus = () => ({ ...state });

async function tagToId(tag: string) {
  if (Date.now() - tagCacheAt > 30_000) {
    const rows = await db.many<{ id: number; tag: string }>("SELECT id, tag FROM equipment WHERE status<>'desativado'");
    tagCache = new Map(rows.map((r) => [r.tag.toUpperCase(), r.id]));
    tagCacheAt = Date.now();
  }
  return tagCache.get(tag.toUpperCase());
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    const items = buffer.splice(0, buffer.length);
    if (!items.length) return;
    try {
      const r = await insertMeasurements(items, 'mqtt', null);
      state.accepted += r.inserted; state.rejected += r.rejected.length;
    } catch (e: any) { state.rejected += items.length; state.lastError = e.message; }
  }, 500);
}

export async function handleTelemetry(tag: string, variable: string | null, payload: string) {
  state.messages++; state.lastMessageAt = new Date().toISOString();
  const id = await tagToId(tag);
  if (!id) { state.rejected++; state.lastError = `TAG desconhecida: ${tag}`; return 0; }
  let data: any;
  try { data = JSON.parse(payload); } catch { data = Number(payload); }
  const ts = typeof data === 'object' && data?.ts ? data.ts : undefined;
  const items: MeasurementInput[] = [];
  if (variable && variable !== 'telemetry') {
    const v = typeof data === 'number' ? data : Number(data?.value);
    if (normalizeVariable(variable) && Number.isFinite(v)) items.push({ equipment_id: id, variable, value: v, measured_at: ts });
  } else if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) if (k !== 'ts' && normalizeVariable(k) && Number.isFinite(Number(v))) items.push({ equipment_id: id, variable: k, value: Number(v), measured_at: ts });
  }
  if (!items.length) { state.rejected++; state.lastError = `Payload sem variáveis válidas em ${tag}`; return 0; }
  buffer.push(...items);
  scheduleFlush();
  return items.length;
}

async function startEmbeddedBroker(): Promise<boolean> {
  const { default: Aedes } = await import('aedes');
  const aedes = new (Aedes as any)();
  if (config.mqtt.username) {
    aedes.authenticate = (_c: any, u: string, p: Buffer, cb: any) => cb(null, u === config.mqtt.username && p?.toString() === config.mqtt.password);
  }
  const server = net.createServer(aedes.handle);
  return new Promise((resolve) => {
    server.once('error', (e: any) => { state.lastError = `Broker embarcado não iniciou: ${e.code === 'EADDRINUSE' ? 'porta ' + config.mqtt.port + ' em uso' : e.message}`; console.warn('[mqtt]', state.lastError); resolve(false); });
    server.listen(config.mqtt.port, () => { console.log(`[mqtt] broker embarcado ouvindo em mqtt://0.0.0.0:${config.mqtt.port}`); resolve(true); });
  });
}

export async function startMqtt() {
  let url = config.mqtt.url;
  if (!url && config.mqtt.embedded) {
    const ok = await startEmbeddedBroker();
    if (!ok) return;
    state.embedded = true;
    url = `mqtt://127.0.0.1:${config.mqtt.port}`;
  }
  if (!url) { console.log('[mqtt] desabilitado (defina MQTT_URL ou MQTT_EMBEDDED=true)'); return; }
  state.enabled = true; state.brokerUrl = url.replace(/\/\/.*@/, '//***@');
  client = mqtt.connect(url, { username: config.mqtt.username, password: config.mqtt.password, reconnectPeriod: 5000, clientId: `cmms-server-${Math.random().toString(16).slice(2, 8)}` });
  const topic = `${config.mqtt.prefix}/+/+`;
  state.topics = [`${config.mqtt.prefix}/{TAG}/telemetry`, `${config.mqtt.prefix}/{TAG}/{variavel}`];
  client.on('connect', () => { state.connected = true; client!.subscribe(topic, { qos: 1 }); console.log(`[mqtt] conectado a ${state.brokerUrl}, assinando ${topic}`); });
  client.on('close', () => { state.connected = false; });
  client.on('error', (e) => { state.lastError = e.message; });
  client.on('message', (t, msg) => {
    const parts = t.split('/');
    if (parts.length !== 3) return;
    state.lastTopic = t;
    handleTelemetry(parts[1], parts[2], msg.toString()).catch((e) => { state.lastError = e.message; });
  });
}

export async function stopMqtt() { client?.end(true); }

/** Ingestão por HTTP (alternativa para ESP32 sem MQTT). */
export async function ingestHttp(tag: string, body: unknown) {
  return handleTelemetry(tag, null, JSON.stringify(body));
}

// util para testes de porta
export const _state = state;
