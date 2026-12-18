/**
 * Simulador de nós ESP32 publicando telemetria via MQTT.
 * Uso: npm run simulate:esp32 -- [--url mqtt://localhost:1883] [--tags MOT-101,BCE-201] [--interval 5] [--fault MOT-101]
 * Dados claramente sintéticos (fictícios) para demonstração.
 */
import mqtt from 'mqtt';
import 'dotenv/config';

const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const url = arg('url', process.env.MQTT_URL || `mqtt://localhost:${process.env.MQTT_PORT || 1883}`);
const prefix = process.env.MQTT_TOPIC_PREFIX || 'cmms';
const tags = arg('tags', 'MOT-101,BCE-201,CMP-301,VNT-501').split(',');
const interval = Number(arg('interval', '5')) * 1000;
const fault = arg('fault', '');

const profiles: Record<string, Record<string, [number, number]>> = {
  MOT: { temperatura: [62, 1.2], vibracao: [1.8, 0.15], corrente: [52, 1.5], tensao: [380, 3], rotacao: [1765, 5] },
  BCE: { temperatura: [55, 1], vibracao: [2.6, 0.2], corrente: [27, 0.8], pressao: [6.2, 0.15] },
  CMP: { temperatura: [78, 1.5], vibracao: [3.0, 0.2], corrente: [64, 1.5], pressao: [8.4, 0.2], umidade: [42, 2] },
  VNT: { temperatura: [48, 1], vibracao: [2.2, 0.2], corrente: [14, 0.5], rotacao: [1180, 6] },
  RED: { temperatura: [65, 1], vibracao: [2.4, 0.2] },
  EST: { corrente: [9, 0.4], rotacao: [1740, 6] },
};
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

const client = mqtt.connect(url, { username: process.env.MQTT_USERNAME || undefined, password: process.env.MQTT_PASSWORD || undefined });
let tick = 0;
client.on('connect', () => {
  console.log(`[esp32-sim] conectado a ${url}. Publicando em ${prefix}/{TAG}/telemetry a cada ${interval / 1000}s para ${tags.join(', ')}${fault ? ` (falha progressiva em ${fault})` : ''}`);
  setInterval(() => {
    tick++;
    for (const tag of tags) {
      const prof = profiles[tag.split('-')[0]] ?? profiles.MOT;
      const payload: Record<string, number | string> = { ts: new Date().toISOString() };
      for (const [k, [mu, sd]] of Object.entries(prof)) {
        let v = mu + gauss() * sd;
        if (tag === fault && (k === 'temperatura' || k === 'vibracao')) v *= 1 + tick * 0.01; // degradação
        payload[k] = Number(v.toFixed(2));
      }
      client.publish(`${prefix}/${tag}/telemetry`, JSON.stringify(payload), { qos: 1 });
    }
    process.stdout.write(`\r[esp32-sim] ciclo ${tick} publicado`);
  }, interval);
});
client.on('error', (e) => { console.error('[esp32-sim] erro:', e.message); });
