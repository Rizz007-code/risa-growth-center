import { getDataset, upsertRows, deleteRows } from '@/lib/dataset';
import { ALL_TABLES, tableDef, normaliseRow } from '@/lib/sheets';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

const EDITABLE_TABLES = ALL_TABLES.filter((t) => t.name !== 'activity_log').map((t) => t.name);

export const GET = route(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const table = sp.get('table') || 'campaigns';
  const def = tableDef(table);
  if (!def) return fail('Unknown table');
  const ds = await getDataset();
  const q = (sp.get('q') || '').toLowerCase();
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const size = Math.min(200, Number(sp.get('pageSize')) || 50);
  let rows = ds.tables[table] || [];
  if (q) rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q)));
  const sortField = table === 'activity_log' ? 'at' : def.timeField || def.idField;
  rows = [...rows].sort((a, b) => String(a[sortField] ?? '').localeCompare(String(b[sortField] ?? '')) || String(a[def.idField]).localeCompare(String(b[def.idField])));
  if (table === 'activity_log') rows.reverse();
  const columns = [...new Set(rows.slice(0, 300).flatMap((r) => Object.keys(r)))];
  return ok({ table, idField: def.idField, editable: EDITABLE_TABLES.includes(table), total: rows.length, page, pageSize: size, columns, rows: rows.slice((page - 1) * size, page * size) });
});

export const PUT = route(async (req: Request) => {
  const { table, row } = await req.json();
  const def = tableDef(table);
  if (!def || !EDITABLE_TABLES.includes(table)) return fail('Table not editable');
  const clean = normaliseRow(def, row);
  if (!clean[def.idField]) return fail(`${def.idField} is required`);
  for (const k of def.numberFields) if (clean[k] !== null && clean[k] !== undefined && Number.isNaN(clean[k])) return fail(`${k} must be a number`);
  await upsertRows(table, [clean], 'user', `Edited ${table} record ${clean[def.idField]}`);
  return ok(clean);
});

export const DELETE = route(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const table = sp.get('table') || '';
  const id = sp.get('id') || '';
  if (!tableDef(table) || !EDITABLE_TABLES.includes(table) || !id) return fail('Table not editable or id missing');
  await deleteRows(table, [id], 'user', `Deleted ${table} record ${id}`);
  return ok({ deleted: id });
});
