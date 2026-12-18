import { EventEmitter } from 'node:events';
import type { Response } from 'express';

/** Barramento interno + Server-Sent Events para atualização em tempo real no navegador. */
export const bus = new EventEmitter();
bus.setMaxListeners(100);
const clients = new Set<Response>();

export function sseHandler(res: Response) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  res.on('close', () => { clearInterval(ping); clients.delete(res); });
}

export function broadcast(event: string, data: unknown) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
  bus.emit(event, data);
}
