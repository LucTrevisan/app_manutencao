/**
 * Camada de acesso a dados.
 * - Com DATABASE_URL: conecta a um PostgreSQL externo via `pg`.
 * - Sem DATABASE_URL: usa PGlite (PostgreSQL compilado em WASM) persistido em disco.
 * Ambos aceitam o mesmo SQL PostgreSQL com parâmetros $1, $2...
 */
import fs from 'node:fs';
import { config } from '../config.js';
import { SCHEMA_SQL } from './schema.js';

type Row = Record<string, any>;
interface Driver {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  kind: 'postgres' | 'pglite';
}

let driver: Driver | null = null;
// PGlite é monoconexão: serializamos transações para evitar intercalação.
let txChain: Promise<unknown> = Promise.resolve();

async function createDriver(): Promise<Driver> {
  if (config.databaseUrl) {
    const pg = await import('pg');
    // numeric/bigint como number
    pg.default.types.setTypeParser(1700, (v: string) => parseFloat(v));
    pg.default.types.setTypeParser(20, (v: string) => parseInt(v, 10));
    const pool = new pg.default.Pool({ connectionString: config.databaseUrl });
    return {
      kind: 'postgres',
      async query(sql, params = []) { return (await pool.query(sql, params as any[])).rows; },
      async exec(sql) { await pool.query(sql); },
      async close() { await pool.end(); },
    };
  }
  const { PGlite, types } = await import('@electric-sql/pglite');
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new PGlite(config.dataDir, {
    parsers: {
      [types.NUMERIC]: (v: string) => parseFloat(v),
      [types.INT8]: (v: string) => parseInt(v, 10),
    },
  });
  await db.waitReady;
  return {
    kind: 'pglite',
    async query(sql, params = []) { return (await db.query<Row>(sql, params as any[])).rows; },
    async exec(sql) { await db.exec(sql); },
    async close() { await db.close(); },
  };
}

export async function initDb() {
  if (driver) return driver;
  driver = await createDriver();
  await driver.exec(SCHEMA_SQL);
  console.log(`[db] conectado (${driver.kind === 'pglite' ? 'PGlite embarcado em ' + config.dataDir : 'PostgreSQL externo'})`);
  return driver;
}

function d(): Driver {
  if (!driver) throw new Error('Banco não inicializado');
  return driver;
}

export const db = {
  async many<T = Row>(sql: string, params?: unknown[]): Promise<T[]> {
    await txChain;
    return (await d().query(sql, params)) as T[];
  },
  async one<T = Row>(sql: string, params?: unknown[]): Promise<T | null> {
    const rows = await db.many<T>(sql, params);
    return rows[0] ?? null;
  },
  async exec(sql: string) { await txChain; return d().exec(sql); },
  /** Executa fn dentro de BEGIN/COMMIT. Consultas dentro devem usar `q`. */
  async tx<T>(fn: (q: <R = Row>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>): Promise<T> {
    if (d().kind === 'postgres') {
      // Pool: usa um cliente dedicado
      const pg = await import('pg');
      const client = new pg.default.Client({ connectionString: config.databaseUrl });
      await client.connect();
      try {
        await client.query('BEGIN');
        const r = await fn(async (sql, p = []) => (await client.query(sql, p as any[])).rows as any);
        await client.query('COMMIT');
        return r;
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      finally { await client.end(); }
    }
    const run = async () => {
      await d().exec('BEGIN');
      try {
        const r = await fn(async (sql, p) => (await d().query(sql, p)) as any);
        await d().exec('COMMIT');
        return r;
      } catch (e) { await d().exec('ROLLBACK'); throw e; }
    };
    const p = txChain.then(run, run);
    txChain = p.catch(() => undefined);
    return p;
  },
  async close() { if (driver) await driver.close(); driver = null; },
  get kind() { return d().kind; },
};
