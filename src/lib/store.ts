// Persistence: Postgres (DATABASE_URL / POSTGRES_URL) in production, a JSON file locally.
// Every table is stored as (tbl, id, data) records so source tables and app tables share one code path.
import fs from 'node:fs';
import path from 'node:path';
import type { Row } from './sheets';

export interface Store {
  kind: 'postgres' | 'file';
  persistent: boolean;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  loadAll(): Promise<Record<string, Row[]>>;
  upsert(tbl: string, idField: string, rows: Row[]): Promise<void>;
  remove(tbl: string, ids: string[]): Promise<void>;
  replaceTables(tables: Record<string, { idField: string; rows: Row[] }>): Promise<void>;
  withLock<T>(fn: () => Promise<T>): Promise<T>;
}

/* ---------------- Postgres ---------------- */
class PgStore implements Store {
  kind = 'postgres' as const;
  persistent = true;
  private pool: any;
  private ready: Promise<void> | null = null;
  constructor(url: string) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require('pg');
    const local = /localhost|127\.0\.0\.1/.test(url);
    this.pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 3 });
  }
  private async init() {
    if (!this.ready) {
      this.ready = (async () => {
        await this.pool.query(`CREATE TABLE IF NOT EXISTS gc_records (tbl text NOT NULL, id text NOT NULL, data jsonb NOT NULL, PRIMARY KEY (tbl, id))`);
        await this.pool.query(`CREATE TABLE IF NOT EXISTS gc_meta (key text PRIMARY KEY, value text)`);
      })().catch((e) => { this.ready = null; throw e; });
    }
    return this.ready;
  }
  async getMeta(key: string) {
    await this.init();
    const r = await this.pool.query('SELECT value FROM gc_meta WHERE key=$1', [key]);
    return r.rows[0]?.value ?? null;
  }
  async setMeta(key: string, value: string) {
    await this.init();
    await this.pool.query('INSERT INTO gc_meta(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [key, value]);
  }
  async loadAll() {
    await this.init();
    const r = await this.pool.query('SELECT tbl, data FROM gc_records');
    const out: Record<string, Row[]> = {};
    for (const { tbl, data } of r.rows) (out[tbl] ||= []).push(data);
    return out;
  }
  private async insertChunks(client: any, tbl: string, idField: string, rows: Row[]) {
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000).map((r) => ({ ...r, __id: String(r[idField]) }));
      await client.query(
        `INSERT INTO gc_records(tbl,id,data) SELECT $1, x->>'__id', x - '__id' FROM jsonb_array_elements($2::jsonb) x
         ON CONFLICT (tbl,id) DO UPDATE SET data=EXCLUDED.data`,
        [tbl, JSON.stringify(chunk)],
      );
    }
  }
  async upsert(tbl: string, idField: string, rows: Row[]) {
    await this.init();
    await this.insertChunks(this.pool, tbl, idField, rows);
  }
  async remove(tbl: string, ids: string[]) {
    await this.init();
    await this.pool.query('DELETE FROM gc_records WHERE tbl=$1 AND id = ANY($2)', [tbl, ids]);
  }
  async replaceTables(tables: Record<string, { idField: string; rows: Row[] }>) {
    await this.init();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const [tbl, { idField, rows }] of Object.entries(tables)) {
        await client.query('DELETE FROM gc_records WHERE tbl=$1', [tbl]);
        await this.insertChunks(client, tbl, idField, rows);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  async withLock<T>(fn: () => Promise<T>) {
    await this.init();
    const client = await this.pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(424242)');
      return await fn();
    } finally {
      await client.query('SELECT pg_advisory_unlock(424242)').catch(() => {});
      client.release();
    }
  }
}

/* ---------------- JSON file (local dev / demo) ---------------- */
interface FileShape { meta: Record<string, string>; tables: Record<string, Record<string, Row>> }
class FileStore implements Store {
  kind = 'file' as const;
  persistent: boolean;
  private file: string;
  private data: FileShape | null = null;
  private chain: Promise<any> = Promise.resolve();
  constructor() {
    const onServerless = !!process.env.VERCEL;
    const dir = onServerless ? '/tmp/growth-center' : path.join(process.cwd(), '.data');
    this.persistent = !onServerless;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'store.json');
  }
  private load(): FileShape {
    if (!this.data) {
      try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = { meta: {}, tables: {} }; }
    }
    return this.data!;
  }
  private save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
  async getMeta(key: string) { return this.load().meta[key] ?? null; }
  async setMeta(key: string, value: string) { this.load().meta[key] = value; this.save(); }
  async loadAll() {
    const d = this.load();
    return Object.fromEntries(Object.entries(d.tables).map(([t, m]) => [t, Object.values(m)]));
  }
  async upsert(tbl: string, idField: string, rows: Row[]) {
    const d = this.load();
    const m = (d.tables[tbl] ||= {});
    for (const r of rows) m[String(r[idField])] = r;
    this.save();
  }
  async remove(tbl: string, ids: string[]) {
    const m = this.load().tables[tbl] || {};
    for (const id of ids) delete m[id];
    this.save();
  }
  async replaceTables(tables: Record<string, { idField: string; rows: Row[] }>) {
    const d = this.load();
    for (const [tbl, { idField, rows }] of Object.entries(tables)) {
      d.tables[tbl] = Object.fromEntries(rows.map((r) => [String(r[idField]), r]));
    }
    this.save();
  }
  async withLock<T>(fn: () => Promise<T>) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }
}

const g = globalThis as any;
export function getStore(): Store {
  if (!g.__gcStore) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    g.__gcStore = url ? new PgStore(url) : new FileStore();
  }
  return g.__gcStore;
}
