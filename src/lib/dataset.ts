// Dataset service: seeding, cached loading (invalidated by a version counter) and all mutations.
import fs from 'node:fs';
import path from 'node:path';
import { getStore } from './store';
import { ALL_TABLES, SOURCE_TABLES, tableDef, type Row } from './sheets';

export interface Dataset {
  version: number;
  tables: Record<string, Row[]>;
  meta: { duplicatesRemoved: Record<string, number>; sourceLabel: string; importedAt: string | null; storage: string; persistent: boolean };
  fieldGuide: Row[];
}

export const DEFAULT_ASSUMPTIONS = {
  key: 'assumptions',
  show_rate: 0.75,          // expected confirmed -> verified visitor rate before the event has happened
  walkin_estimate: 100,     // expected unregistered walk-in visitors
  spend_elasticity: 0.3,    // diminishing-returns exponent used by the budget planner
};

let originalCache: any = null;
export function loadOriginal() {
  if (!originalCache) originalCache = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'original.json'), 'utf8'));
  return originalCache;
}

function seedTasks(): Row[] {
  const t = (id: number, title: string, campaign_id: string | null, owner_name: string, due_date: string, status: string, priority: string, description: string) => ({
    task_id: `TK-${String(id).padStart(3, '0')}`, title, description, campaign_id, owner_name, due_date, status, priority,
    source: 'seed (simulated)', created_at: '2025-03-15T10:00:00+05:30', updated_at: '2025-03-15T10:00:00+05:30',
  });
  return [
    t(1, 'Onboard 10 more college clubs for group passes', 'C04', 'Meera Iyer', '2025-03-25', 'in_progress', 'high', 'College Partnerships has the best show-up rate; expand club MoUs with group registration links.'),
    t(2, 'Launch "bring 3 friends" referral reward', 'C05', 'Dev Malhotra', '2025-03-20', 'done', 'high', 'Priority entry + merch for 3 confirmed referrals.'),
    t(3, 'Cut broad prospecting ad sets; keep retargeting only', 'C02', 'Arjun Verma', '2025-03-22', 'todo', 'high', 'Paid Social cost per registration is ~2x the blend. Move budget to retargeting engaged people.'),
    t(4, 'Renegotiate creator deals to pay-per-registration', 'C03', 'Nisha Rao', '2025-03-28', 'todo', 'medium', 'Creator Partners registrations show lower confirmation. Move to performance-based terms.'),
    t(5, 'WhatsApp reminder sequence (D-7, D-2, D-0) for confirmed registrants', null, 'Dev Malhotra', '2025-04-05', 'todo', 'high', 'Protect the confirmed -> attended conversion; prioritise early registrants (>6 weeks before event).'),
    t(6, 'Recover abandoned registration forms', 'C02', 'Arjun Verma', '2025-03-30', 'todo', 'medium', 'People with a registration_start but no completed registration: send one-click resume link.'),
    t(7, 'Ambassador leaderboard + weekly rewards', 'C01', 'Meera Iyer', '2025-03-18', 'done', 'medium', 'Tiered rewards for ambassadors by confirmed registrations.'),
    t(8, 'Add 2 extra scanner lanes for Day-1 evening peak', null, 'Nisha Rao', '2025-04-10', 'todo', 'medium', 'Peak gate load is around the evening pro-show; avoid manual admission backlog.'),
  ];
}

async function seedIfNeeded() {
  const store = getStore();
  if ((await store.getMeta('seeded')) === '1') return;
  await store.withLock(async () => {
    if ((await store.getMeta('seeded')) === '1') return;
    const orig = loadOriginal();
    const tables: Record<string, { idField: string; rows: Row[] }> = {};
    for (const def of SOURCE_TABLES) tables[def.name] = { idField: def.idField, rows: orig.tables[def.name] || [] };
    tables.tasks = { idField: 'task_id', rows: seedTasks() };
    tables.settings = { idField: 'key', rows: [DEFAULT_ASSUMPTIONS] };
    tables.activity_log = { idField: 'log_id', rows: [logRow('system', 'seed', 'Loaded original CampusFest 2025 attendee dataset')] };
    await store.replaceTables(tables);
    await store.setMeta('duplicatesRemoved', JSON.stringify(orig.duplicatesRemoved || {}));
    await store.setMeta('sourceLabel', 'Original assignment dataset');
    await store.setMeta('importedAt', '');
    await store.setMeta('version', String(Date.now()));
    await store.setMeta('seeded', '1');
  });
}

function logRow(actor: string, action: string, detail: string): Row {
  const now = new Date();
  return { log_id: `LG-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`, at: now.toISOString(), actor, action, detail };
}

const g = globalThis as any;
export async function getDataset(): Promise<Dataset> {
  await seedIfNeeded();
  const store = getStore();
  const version = Number(await store.getMeta('version')) || 0;
  const cached: Dataset | undefined = g.__gcDataset;
  if (cached && cached.version === version) return cached;
  const all = await store.loadAll();
  const tables: Record<string, Row[]> = {};
  for (const def of ALL_TABLES) tables[def.name] = all[def.name] || [];
  const ds: Dataset = {
    version,
    tables,
    meta: {
      duplicatesRemoved: JSON.parse((await store.getMeta('duplicatesRemoved')) || '{}'),
      sourceLabel: (await store.getMeta('sourceLabel')) || 'Original assignment dataset',
      importedAt: (await store.getMeta('importedAt')) || null,
      storage: store.kind,
      persistent: store.persistent,
    },
    fieldGuide: loadOriginal().fieldGuide || [],
  };
  g.__gcDataset = ds;
  return ds;
}

async function bump() {
  await getStore().setMeta('version', String(Date.now()));
}

export function getAssumptions(ds: Dataset) {
  return { ...DEFAULT_ASSUMPTIONS, ...(ds.tables.settings.find((s) => s.key === 'assumptions') || {}) };
}

export async function upsertRows(table: string, rows: Row[], actor: string, detail: string) {
  const def = tableDef(table);
  if (!def) throw new Error(`Unknown table ${table}`);
  for (const r of rows) if (r[def.idField] === undefined || r[def.idField] === null || r[def.idField] === '') throw new Error(`Missing ${def.idField}`);
  await getDataset();
  const store = getStore();
  await store.upsert(table, def.idField, rows);
  if (table !== 'activity_log') await store.upsert('activity_log', 'log_id', [logRow(actor, `upsert:${table}`, detail)]);
  await bump();
}

export async function deleteRows(table: string, ids: string[], actor: string, detail: string) {
  const def = tableDef(table);
  if (!def) throw new Error(`Unknown table ${table}`);
  await getDataset();
  const store = getStore();
  await store.remove(table, ids);
  await store.upsert('activity_log', 'log_id', [logRow(actor, `delete:${table}`, detail)]);
  await bump();
}

export async function importTables(tables: Record<string, Row[]>, duplicatesRemoved: Record<string, number>, label: string) {
  await getDataset();
  const store = getStore();
  const payload: Record<string, { idField: string; rows: Row[] }> = {};
  for (const [name, rows] of Object.entries(tables)) payload[name] = { idField: tableDef(name)!.idField, rows };
  await store.replaceTables(payload);
  const prev = JSON.parse((await store.getMeta('duplicatesRemoved')) || '{}');
  for (const k of Object.keys(tables)) prev[k] = duplicatesRemoved[k] || 0;
  await store.setMeta('duplicatesRemoved', JSON.stringify(prev));
  await store.setMeta('sourceLabel', label);
  await store.setMeta('importedAt', new Date().toISOString());
  await store.upsert('activity_log', 'log_id', [logRow('user', 'import', `${label}: replaced ${Object.keys(tables).join(', ')}`)]);
  await bump();
}

export async function resetToOriginal(includeTasks: boolean) {
  await getDataset();
  const store = getStore();
  const orig = loadOriginal();
  const tables: Record<string, { idField: string; rows: Row[] }> = {};
  for (const def of SOURCE_TABLES) tables[def.name] = { idField: def.idField, rows: orig.tables[def.name] || [] };
  if (includeTasks) tables.tasks = { idField: 'task_id', rows: seedTasks() };
  tables.settings = { idField: 'key', rows: [DEFAULT_ASSUMPTIONS] };
  await store.replaceTables(tables);
  await store.setMeta('duplicatesRemoved', JSON.stringify(orig.duplicatesRemoved || {}));
  await store.setMeta('sourceLabel', 'Original assignment dataset');
  await store.setMeta('importedAt', '');
  await store.upsert('activity_log', 'log_id', [logRow('user', 'reset', `Reset source data to original${includeTasks ? ' (incl. tasks)' : ''}`)]);
  await bump();
}

export function nextId(rows: Row[], field: string, prefix: string, width = 3) {
  let max = 0;
  for (const r of rows) {
    const m = String(r[field] ?? '').match(new RegExp(`^${prefix}(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}
