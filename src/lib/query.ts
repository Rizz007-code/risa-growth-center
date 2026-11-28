// Safe, generic aggregation over (deduplicated) tables — used by the copilot for questions
// the pre-built metrics don't cover. No code execution; only whitelisted operations.
import type { Dataset } from './dataset';
import { prepare, endOfDay, statusAsOf, istDate } from './analytics';
import { tableDef, type Row } from './sheets';

export const QUERYABLE = ['campaigns', 'campaign_daily', 'people', 'lead_interactions', 'registrations', 'registration_history', 'checkins', 'targets', 'tasks'] as const;

export interface QueryArgs {
  table: string;
  filters?: { field: string; op: string; value?: string }[];
  group_by?: string[];
  metrics?: { fn: string; field?: string }[];
  as_of?: string;
  apply_as_of?: boolean;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
  limit?: number;
}

const weekStart = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
};

/** Rows enriched with helpful derived fields (person_type, current_status, date, week). */
function rowsFor(ds: Dataset, table: string, asOf: string, applyAsOf: boolean): Row[] {
  const p = prepare(ds);
  const def = tableDef(table);
  const end = endOfDay(asOf);
  let rows = ds.tables[table] || [];
  const tf = def?.timeField;
  if (applyAsOf && tf) rows = rows.filter((r) => {
    const v = r[tf];
    if (!v) return true;
    return String(v).length === 10 ? String(v) <= asOf : Date.parse(String(v)) <= end;
  });
  const st = table === 'registrations' ? statusAsOf(p, end) : null;
  return rows.map((r) => {
    const x: Row = { ...r };
    if (r.person_id !== undefined) x.person_type = p.personType.get(r.person_id) ?? null;
    if (st) x.current_status = st.get(r.registration_id) || 'interested';
    if (table === 'checkins') x.is_verified_admission = r.result === 'admitted' && r.verification === 'verified';
    if (tf && r[tf]) {
      const v = String(r[tf]);
      x.date = v.length === 10 ? v : istDate(Date.parse(v));
      x.week = weekStart(x.date);
      x.month = x.date.slice(0, 7);
    }
    return x;
  });
}

function match(r: Row, f: { field: string; op: string; value?: string }) {
  const v = r[f.field];
  const raw = f.value ?? '';
  const num = Number(raw);
  const cmp = (a: any) => (typeof a === 'number' && raw !== '' && !Number.isNaN(num) ? a - num : String(a ?? '').localeCompare(raw));
  switch (f.op) {
    case 'eq': return String(v ?? '').toLowerCase() === raw.toLowerCase() || (typeof v === 'number' && v === num) || (typeof v === 'boolean' && String(v) === raw.toLowerCase());
    case 'neq': return !(String(v ?? '').toLowerCase() === raw.toLowerCase());
    case 'gt': return v !== null && v !== undefined && cmp(v) > 0;
    case 'gte': return v !== null && v !== undefined && cmp(v) >= 0;
    case 'lt': return v !== null && v !== undefined && cmp(v) < 0;
    case 'lte': return v !== null && v !== undefined && cmp(v) <= 0;
    case 'in': return raw.split(',').map((s) => s.trim().toLowerCase()).includes(String(v ?? '').toLowerCase());
    case 'contains': return String(v ?? '').toLowerCase().includes(raw.toLowerCase());
    case 'is_empty': return v === null || v === undefined || v === '';
    case 'not_empty': return !(v === null || v === undefined || v === '');
    default: throw new Error(`Unsupported operator "${f.op}"`);
  }
}

export function runQuery(ds: Dataset, args: QueryArgs, defaultAsOf: string) {
  if (!QUERYABLE.includes(args.table as any)) return { error: `Unknown table "${args.table}". Queryable: ${QUERYABLE.join(', ')}` };
  const asOf = args.as_of || defaultAsOf;
  let rows = rowsFor(ds, args.table, asOf, args.apply_as_of !== false);
  const fields = new Set(rows.flatMap((r) => Object.keys(r)).slice(0, 200));
  for (const f of args.filters || []) {
    if (rows.length && !fields.has(f.field)) return { error: `Unknown field "${f.field}" on ${args.table}. Available: ${[...fields].join(', ')}` };
    rows = rows.filter((r) => match(r, f));
  }
  const metrics = args.metrics?.length ? args.metrics : [{ fn: 'count' }];
  for (const m of metrics) if (m.field && rows.length && !fields.has(m.field)) return { error: `Unknown field "${m.field}" on ${args.table}. Available: ${[...fields].join(', ')}` };
  const groupBy = args.group_by || [];
  for (const gb of groupBy) if (rows.length && !fields.has(gb)) return { error: `Unknown group_by field "${gb}". Available: ${[...fields].join(', ')}` };
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = JSON.stringify(groupBy.map((g) => r[g] ?? null));
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const agg = (rs: Row[], m: { fn: string; field?: string }) => {
    const vals = m.field ? rs.map((r) => r[m.field!]).filter((v) => v !== null && v !== undefined && v !== '') : [];
    const nums = vals.map(Number).filter((n) => !Number.isNaN(n));
    switch (m.fn) {
      case 'count': return rs.length;
      case 'count_distinct': return new Set(vals.map(String)).size;
      case 'sum': return nums.reduce((a, b) => a + b, 0);
      case 'avg': return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null;
      case 'min': return vals.length ? vals.reduce((a, b) => (a < b ? a : b)) : null;
      case 'max': return vals.length ? vals.reduce((a, b) => (a > b ? a : b)) : null;
      default: throw new Error(`Unsupported metric fn "${m.fn}"`);
    }
  };
  let out = [...groups.entries()].map(([k, rs]) => {
    const keyVals = JSON.parse(k);
    const o: Row = {};
    groupBy.forEach((g, i) => (o[g] = keyVals[i]));
    for (const m of metrics) o[m.field ? `${m.fn}_${m.field}` : m.fn] = agg(rs, m);
    return o;
  });
  if (!groupBy.length && !out.length) out = [Object.fromEntries(metrics.map((m) => [m.field ? `${m.fn}_${m.field}` : m.fn, m.fn === 'count' || m.fn === 'count_distinct' || m.fn === 'sum' ? 0 : null]))];
  const sortKey = args.sort_by || (metrics[0].field ? `${metrics[0].fn}_${metrics[0].field}` : metrics[0].fn);
  out.sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
    return args.sort_dir === 'asc' ? c : -c;
  });
  const limit = Math.min(args.limit || 50, 200);
  return {
    table: args.table, as_of: asOf, as_of_applied: args.apply_as_of !== false && !!tableDef(args.table)?.timeField,
    matched_rows: rows.length, groups: out.length, truncated: out.length > limit, rows: out.slice(0, limit),
    note: 'Source tables are de-duplicated by stable ID at import. Derived fields: person_type, current_status (registrations), is_verified_admission (checkins), date/week/month.',
  };
}

/** Return sample raw records (for "show me" questions), limited and as-of filtered. */
export function sampleRecords(ds: Dataset, table: string, filters: QueryArgs['filters'], asOf: string, limit = 10) {
  if (!QUERYABLE.includes(table as any)) return { error: `Unknown table "${table}"` };
  let rows = rowsFor(ds, table, asOf, true);
  for (const f of filters || []) rows = rows.filter((r) => match(r, f));
  return { table, matched_rows: rows.length, rows: rows.slice(0, Math.min(limit, 25)) };
}

/** Safe arithmetic evaluator: numbers, + - * / % ^, parentheses, and min/max/round/abs/sqrt. */
export function calculate(expr: string): { expression: string; result?: number; error?: string } {
  const s = expr.replace(/,/g, '').replace(/₹/g, '');
  let i = 0;
  const peek = () => s[i];
  const ws = () => { while (s[i] === ' ') i++; };
  const num = (): number => {
    ws();
    if (peek() === '(') { i++; const v = add(); ws(); if (s[i++] !== ')') throw new Error('Missing )'); return v; }
    if (peek() === '-') { i++; return -num(); }
    const fm = s.slice(i).match(/^(min|max|round|abs|sqrt)\s*\(/);
    if (fm) {
      i += fm[0].length; const argsV: number[] = [add()];
      ws(); while (s[i] === ',') { i++; argsV.push(add()); ws(); }
      if (s[i++] !== ')') throw new Error('Missing )');
      const f = fm[1];
      if (f === 'round') return argsV.length > 1 ? Math.round(argsV[0] * 10 ** argsV[1]) / 10 ** argsV[1] : Math.round(argsV[0]);
      return (Math as any)[f](...argsV);
    }
    const m = s.slice(i).match(/^\d+(\.\d+)?(e[+-]?\d+)?%?/i);
    if (!m) throw new Error(`Unexpected token at "${s.slice(i, i + 10)}"`);
    i += m[0].length;
    return m[0].endsWith('%') ? parseFloat(m[0]) / 100 : parseFloat(m[0]);
  };
  const pow = (): number => { let v = num(); ws(); while (peek() === '^') { i++; v = Math.pow(v, num()); ws(); } return v; };
  const mul = (): number => { let v = pow(); ws(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = pow(); v = o === '*' ? v * r : v / r; ws(); } return v; };
  const add = (): number => { let v = mul(); ws(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = mul(); v = o === '+' ? v + r : v - r; ws(); } return v; };
  try {
    const v = add(); ws();
    if (i < s.length) throw new Error(`Unexpected "${s.slice(i)}"`);
    return { expression: expr, result: Math.round(v * 1e6) / 1e6 };
  } catch (e: any) { return { expression: expr, error: e.message }; }
}
