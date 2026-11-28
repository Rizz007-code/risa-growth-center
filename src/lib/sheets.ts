// Source-table definitions + workbook/CSV parsing.
// Self-contained (no local imports) so the Node seed script can import it directly.
import * as XLSX from 'xlsx';

export type Row = Record<string, any>;

export interface TableDef {
  name: string;            // canonical name (matches the CSV file names in the field guide)
  sheet: string;           // sheet name in the Google Sheet export
  idField: string;         // stable key used for de-duplication and edits
  timeField?: string;      // field used for "as of" filtering
  dateFields: string[];    // fields normalised to IST ISO strings
  numberFields: string[];
}

export const SOURCE_TABLES: TableDef[] = [
  { name: 'event', sheet: 'Event', idField: 'event_name', dateFields: ['history_start', 'history_end', 'event_starts_at', 'event_ends_at'], numberFields: [] },
  { name: 'targets', sheet: 'Targets', idField: 'target_version', timeField: 'effective_at', dateFields: ['effective_at'], numberFields: ['identified_external_people_goal', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr'] },
  { name: 'campaigns', sheet: 'Campaigns', idField: 'campaign_id', dateFields: ['created_at', 'planned_start_at', 'planned_end_at'], numberFields: ['planned_budget_inr'] },
  { name: 'campaign_daily', sheet: 'Daily Marketing', idField: 'activity_id', timeField: 'activity_date', dateFields: ['activity_date'], numberFields: ['impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr'] },
  { name: 'people', sheet: 'People', idField: 'person_id', timeField: 'first_seen_at', dateFields: ['first_seen_at'], numberFields: [] },
  { name: 'lead_interactions', sheet: 'Interest and Engagement', idField: 'interaction_id', timeField: 'occurred_at', dateFields: ['occurred_at'], numberFields: [] },
  { name: 'registrations', sheet: 'Registrations', idField: 'registration_id', timeField: 'registered_at', dateFields: ['registered_at'], numberFields: [] },
  { name: 'registration_history', sheet: 'Registration History', idField: 'history_id', timeField: 'effective_at', dateFields: ['effective_at'], numberFields: [] },
  { name: 'checkins', sheet: 'Check-ins', idField: 'event_id', timeField: 'occurred_at', dateFields: ['occurred_at'], numberFields: [] },
];

// App-owned tables (not in the source pack)
export const APP_TABLES: TableDef[] = [
  { name: 'tasks', sheet: '', idField: 'task_id', dateFields: [], numberFields: [] },
  { name: 'activity_log', sheet: '', idField: 'log_id', dateFields: [], numberFields: [] },
  { name: 'settings', sheet: '', idField: 'key', dateFields: [], numberFields: [] },
];

export const ALL_TABLES = [...SOURCE_TABLES, ...APP_TABLES];
export const tableDef = (name: string) => ALL_TABLES.find((t) => t.name === name);

const DATE_ONLY_FIELDS = new Set(['activity_date', 'history_start', 'history_end']);
const pad = (n: number) => String(n).padStart(2, '0');

/** Excel serial (days since 1899-12-30, wall-clock IST) -> ISO string with +05:30 */
function serialToIso(serial: number, dateOnly: boolean): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000); // treat wall clock as UTC to extract parts
  const d = new Date(ms);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  if (dateOnly) return date;
  return `${date}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`;
}

/** Normalise any date-ish value to IST ISO text. Unparseable values are kept as-is. */
export function normaliseDate(v: any, field: string): any {
  if (v === null || v === undefined || v === '') return null;
  const dateOnly = DATE_ONLY_FIELDS.has(field);
  if (typeof v === 'number') return serialToIso(v, dateOnly);
  if (v instanceof Date) return serialToIso(v.getTime() / 86400000 + 25569, dateOnly);
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return s;
  if (dateOnly) return m[1];
  let time = m[2] || '00:00:00';
  if (time.length === 5) time += ':00';
  if (!m[3] || m[3] === '+05:30' || m[3] === '+0530') return `${m[1]}T${time}+05:30`;
  // other offsets: convert to IST
  const t = Date.parse(`${m[1]}T${time}${m[3] === 'Z' ? 'Z' : m[3]}`);
  if (Number.isNaN(t)) return s;
  return serialToIso(t / 86400000 + 25569 + 5.5 / 24, false);
}

export function normaliseRow(def: TableDef, raw: Row): Row {
  const row: Row = {};
  for (const [k0, v0] of Object.entries(raw)) {
    const k = String(k0).trim();
    if (!k || k.startsWith('__EMPTY')) continue;
    let v: any = typeof v0 === 'string' ? v0.trim() : v0;
    if (v === '') v = null;
    if (def.dateFields.includes(k)) v = normaliseDate(v, k);
    else if (def.numberFields.includes(k)) v = v === null ? null : Number(v);
    else if (typeof v === 'string' && /^(true|false)$/i.test(v) && k === 'fictional') v = v.toLowerCase() === 'true';
    row[k] = v;
  }
  return row;
}

export interface ParseResult {
  tables: Record<string, Row[]>;
  duplicatesRemoved: Record<string, number>;
  conflictingDuplicates: Record<string, number>;
  fieldGuide: Row[];
  readme: Row[];
  warnings: string[];
}

function dedupe(def: TableDef, rows: Row[], res: ParseResult): Row[] {
  const byId = new Map<string, Row>();
  let dup = 0, conflict = 0;
  rows.forEach((r, i) => {
    let id = r[def.idField];
    if (id === null || id === undefined || id === '') {
      if (def.name === 'targets' && r.effective_at) id = r.effective_at;
      else { id = `${def.name}-row-${i + 1}`; }
      r[def.idField] = r[def.idField] ?? id;
    }
    id = String(id);
    const prev = byId.get(id);
    if (prev) {
      dup++;
      if (JSON.stringify(prev) !== JSON.stringify(r)) conflict++;
      byId.set(id, r); // later copy wins (import retry)
    } else byId.set(id, r);
  });
  if (dup) res.duplicatesRemoved[def.name] = dup;
  if (conflict) res.conflictingDuplicates[def.name] = conflict;
  return [...byId.values()];
}

const CSV_ALIASES: Record<string, string> = {
  event: 'event', targets: 'targets', campaigns: 'campaigns', campaign_daily: 'campaign_daily', daily_marketing: 'campaign_daily',
  people: 'people', lead_interactions: 'lead_interactions', interest_and_engagement: 'lead_interactions', registrations: 'registrations',
  registration_history: 'registration_history', checkins: 'checkins', 'check-ins': 'checkins', check_ins: 'checkins',
};

/** Parse an uploaded .xlsx workbook (sheet names as in the original) or a single CSV (named after its table). */
export function parseWorkbook(buf: Uint8Array | ArrayBuffer, fileName = 'upload.xlsx'): ParseResult {
  const res: ParseResult = { tables: {}, duplicatesRemoved: {}, conflictingDuplicates: {}, fieldGuide: [], readme: [], warnings: [] };
  const isCsv = /\.csv$/i.test(fileName);
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: isCsv });
  const sheetFor = (def: TableDef) => {
    if (isCsv) {
      const base = fileName.replace(/^.*[\\/]/, '').replace(/\.csv$/i, '').toLowerCase().replace(/\s+/g, '_');
      return CSV_ALIASES[base] === def.name ? wb.Sheets[wb.SheetNames[0]] : undefined;
    }
    const name = wb.SheetNames.find((n) => n.trim().toLowerCase() === def.sheet.toLowerCase() || n.trim().toLowerCase() === def.name);
    return name ? wb.Sheets[name] : undefined;
  };
  for (const def of SOURCE_TABLES) {
    const ws = sheetFor(def);
    if (!ws) continue;
    const raw = XLSX.utils.sheet_to_json<Row>(ws, { defval: null, raw: true });
    const rows = raw.map((r) => normaliseRow(def, r)).filter((r) => Object.values(r).some((v) => v !== null));
    res.tables[def.name] = dedupe(def, rows, res);
  }
  if (!isCsv) {
    const fg = wb.SheetNames.find((n) => n.toLowerCase() === 'field guide');
    if (fg) res.fieldGuide = XLSX.utils.sheet_to_json<Row>(wb.Sheets[fg], { defval: null });
    const rm = wb.SheetNames.find((n) => n.toLowerCase() === 'read me');
    if (rm) res.readme = XLSX.utils.sheet_to_json<Row>(wb.Sheets[rm], { defval: null });
  }
  if (!Object.keys(res.tables).length) res.warnings.push('No recognised source tables found. Use the original sheet names (e.g. "Daily Marketing") or CSV names (e.g. campaign_daily.csv).');
  return res;
}
