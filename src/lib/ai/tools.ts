// Copilot tools: declarations (Gemini function-calling schema) + executors over live app data.
import type { Dataset } from '../dataset';
import { snapshot, timeSeries, diagnostics, simulate, optimise, UNATTRIBUTED, endOfDay } from '../analytics';
import { runQuery, sampleRecords, calculate, QUERYABLE } from '../query';
import type { Row } from '../sheets';

export interface PendingAction { id: string; type: 'create_task' | 'update_campaign' | 'update_task'; summary: string; payload: Record<string, any> }
export interface ToolContext { ds: Dataset; asOf: string; pending: PendingAction[] }

const S = (description: string, extra: any = {}) => ({ type: 'string', description, ...extra });
const N = (description: string) => ({ type: 'number', description });
const AS_OF = S('Snapshot date YYYY-MM-DD (end of day IST). Omit to use the date currently selected in the app.');
const FILTERS = {
  type: 'array', description: 'Row filters (AND).',
  items: { type: 'object', properties: { field: S('Field name'), op: S('Operator', { enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'is_empty', 'not_empty'] }), value: S('Value as text; comma-separated for "in"') }, required: ['field', 'op'] },
};

export const toolDeclarations = [
  { name: 'get_overview', description: 'Headline KPIs as of a date: identified people, registrations, confirmed, verified visitors, spend vs budget, goals & progress, projection to event day, rule-based insights and data-quality notes. Start here for most questions.', parameters: { type: 'object', properties: { as_of: AS_OF } } },
  { name: 'get_campaign_performance', description: 'Per-campaign funnel (identified → engaged → registered → confirmed → visitors), conversion rates, spend, cost per stage, last-7 vs prior-7 day flow, health label (SCALE/MAINTAIN/FIX/CUT) with reasons and bottleneck stage, owner, status, planned budget.', parameters: { type: 'object', properties: { as_of: AS_OF, campaign_ids: { type: 'array', items: { type: 'string' }, description: 'Optional campaign IDs (e.g. C02). Omit for all.' } } } },
  { name: 'get_time_series', description: 'Daily or weekly series for trend questions. Metrics: newIdentified, newRegistrations, newVisitors, spend, impressions, clicks, lpSessions, cancellations, identified (cumulative), registrations (cumulative), confirmed (stock), visitors (cumulative), cumulativeSpend, registrationGoal, visitorGoal.', parameters: { type: 'object', properties: { metrics: { type: 'array', items: { type: 'string' } }, as_of: AS_OF, start_date: S('YYYY-MM-DD, default history start'), campaign_id: S('Optional campaign ID'), granularity: S('day or week', { enum: ['day', 'week'] }) }, required: ['metrics'] } },
  { name: 'get_diagnostics', description: 'Leading indicators (show rate of confirmed registrants with vs without brochure download / question / email engagement), show rate by registration lead time, recoverable leads (identified-not-registered, abandoned forms) by campaign, pipeline at risk (waitlisted/cancelled/interested) and peak gate hours.', parameters: { type: 'object', properties: { as_of: AS_OF } } },
  {
    name: 'query_data', description: `Generic aggregation for questions not covered by other tools. Tables: ${QUERYABLE.join(', ')}. Rows are de-duplicated and filtered to the as-of date on their time field. Derived fields: person_type, current_status (registrations), is_verified_admission (checkins), date, week, month. Example: verified external visitors by day = table checkins, filters [is_verified_admission eq true, person_type eq external], metrics [count_distinct person_id], group_by [date].`,
    parameters: { type: 'object', properties: {
      table: S('Table name', { enum: [...QUERYABLE] }), filters: FILTERS, group_by: { type: 'array', items: { type: 'string' } },
      metrics: { type: 'array', items: { type: 'object', properties: { fn: S('Aggregate', { enum: ['count', 'count_distinct', 'sum', 'avg', 'min', 'max'] }), field: S('Field (not needed for count)') }, required: ['fn'] } },
      as_of: AS_OF, apply_as_of: { type: 'boolean', description: 'Default true. Set false only to include records after the as-of date.' }, sort_by: S('Output column to sort by'), sort_dir: S('asc|desc', { enum: ['asc', 'desc'] }), limit: N('Max groups (default 50)'),
    }, required: ['table'] },
  },
  { name: 'get_records', description: 'Return up to 25 raw records (e.g. to inspect specific people, registrations, tasks or daily rows).', parameters: { type: 'object', properties: { table: S('Table', { enum: [...QUERYABLE] }), filters: FILTERS, as_of: AS_OF, limit: N('Max rows, ≤25') }, required: ['table'] } },
  { name: 'calculate', description: 'Evaluate an arithmetic expression exactly (+ - * / ^ %, parentheses, min/max/round/abs/sqrt). Use for every non-trivial calculation instead of mental math.', parameters: { type: 'object', properties: { expression: S('e.g. (93000/340) / (274000/1925)') }, required: ['expression'] } },
  { name: 'list_tasks', description: 'List execution tasks with owner, campaign, due date, status, priority. Overdue = due before the as-of date and not done.', parameters: { type: 'object', properties: { status: S('todo|in_progress|blocked|done'), campaign_id: S('Campaign ID'), owner_name: S('Owner name'), overdue_only: { type: 'boolean' } } } },
  { name: 'simulate_budget', description: 'What-if budget reallocation using diminishing-returns response curves calibrated on each campaign\'s current spend and outcome. Pass allocations to test a plan, or optimise=true to get a greedy optimal split of the same total (each campaign bounded 50–200% of current).', parameters: { type: 'object', properties: { allocations: { type: 'array', items: { type: 'object', properties: { campaign_id: S('Campaign ID'), spend: N('New total spend in INR') }, required: ['campaign_id', 'spend'] } }, optimise: { type: 'boolean' }, total_budget: N('Optional total for optimise'), elasticity: N('Optional 0–0.9, default from settings'), as_of: AS_OF } } },
  { name: 'get_data_dictionary', description: 'Field meanings, metric definitions and what the data does NOT contain. Use when unsure whether data can answer a question.', parameters: { type: 'object', properties: { table: S('Optional table name') } } },
  { name: 'propose_task', description: 'Propose creating a task in the management tool. Does NOT create it: the user must click Confirm. Use after recommending an action.', parameters: { type: 'object', properties: { title: S('Short imperative title'), description: S('What/why, citing the data'), campaign_id: S('Campaign ID or empty'), owner_name: S('Owner (use the campaign owner when relevant)'), due_date: S('YYYY-MM-DD'), priority: S('high|medium|low', { enum: ['high', 'medium', 'low'] }) }, required: ['title', 'priority'] } },
  { name: 'propose_campaign_update', description: 'Propose changing a campaign (status, planned budget, owner, notes). Requires user confirmation.', parameters: { type: 'object', properties: { campaign_id: S('Campaign ID'), status: S('active|paused|stopped', { enum: ['active', 'paused', 'stopped'] }), planned_budget_inr: N('New planned budget INR'), owner_name: S('New owner'), notes: S('Note to append'), reason: S('Data-backed reason') }, required: ['campaign_id', 'reason'] } },
  { name: 'propose_task_update', description: 'Propose updating an existing task (status, due date, owner, priority). Requires user confirmation.', parameters: { type: 'object', properties: { task_id: S('Task ID e.g. TK-003'), status: S('todo|in_progress|blocked|done'), due_date: S('YYYY-MM-DD'), owner_name: S('Owner'), priority: S('high|medium|low'), reason: S('Why') }, required: ['task_id'] } },
];

const NOT_IN_DATA = [
  'Demographics (age, gender, year of study), college/university names, city/locality of people',
  'Ticket price, revenue, whether the event was free or paid, sponsorship money (separate track), profit',
  'Venue capacity, footfall by zone, dwell time, satisfaction/NPS',
  'Unique (de-duplicated) reach across days or platforms; ad creative or audience-level breakdowns',
  'Causal/incremental impact — attribution is the recorded source campaign only',
  'Anything after the dataset history_end date; future outcomes are projections based on assumptions',
];

function compactCampaign(c: any) {
  return {
    id: c.campaign_id, name: c.campaign_name, channel: c.channel, owner: c.owner_name, status: c.status, planned_budget_inr: c.planned_budget_inr,
    spend: c.spend, impressions: c.impressions, clicks: c.clicks, landing_sessions: c.lpSessions, anon_registration_starts: c.regStartsAnon,
    identified: c.identified, engaged_high_intent: c.engaged, opted_out: c.optOuts, registered: c.registered, confirmed: c.confirmed, interested: c.interested, waitlisted: c.waitlisted, cancelled: c.cancelled, verified_visitors: c.visitors, visitors_with_registration: c.visitorsRegistered,
    rates_pct: c.rates, cost_inr: c.costs, last_7_days: c.last7, prior_7_days: c.prev7, health: c.health, notes: c.notes,
  };
}

export async function executeTool(name: string, args: any, ctx: ToolContext): Promise<any> {
  const asOf = args?.as_of && /^\d{4}-\d{2}-\d{2}$/.test(args.as_of) ? args.as_of : ctx.asOf;
  const ds = ctx.ds;
  switch (name) {
    case 'get_overview': {
      const s = snapshot(ds, asOf);
      return {
        as_of: s.asOf, phase: s.phase, event: { name: s.event.name, starts: s.event.startsAt, ends: s.event.endsAt, data_covers: `${s.event.historyStart}..${s.event.historyEnd}` },
        target_version: s.target, totals: { identified: s.totals.identified, engaged_high_intent: s.totals.engaged, registered: s.totals.registered, confirmed: s.totals.confirmed, interested: s.totals.interested, waitlisted: s.totals.waitlisted, cancelled: s.totals.cancelled, verified_visitors: s.totals.visitors, visitors_with_registration: s.totals.visitorsRegistered, walk_in_visitors: s.totals.visitors - s.totals.visitorsRegistered, spend_inr: s.totals.spend, impressions: s.totals.impressions, clicks: s.totals.clicks },
        rates_pct: s.totals.rates, cost_inr: s.totals.costs, attributed_campaigns_only: { visitors: s.attributed.visitors, cost_per_visitor: s.attributed.costs.perVisitor, cost_per_confirmed: s.attributed.costs.perConfirmed },
        progress_pct: s.progress, projection: s.projection, insights: s.insights.map((i) => ({ severity: i.severity, title: i.title, detail: i.detail })),
        campaign_health: s.campaigns.map((c) => ({ id: c.campaign_id, name: c.campaign_name, label: c.health.label, bottleneck: c.health.bottleneck })),
        data_quality: s.dataQuality, assumptions: s.assumptions, data_source: s.dataSource,
      };
    }
    case 'get_campaign_performance': {
      const s = snapshot(ds, asOf);
      const ids: string[] | undefined = args?.campaign_ids?.length ? args.campaign_ids : undefined;
      const rows = s.campaigns.filter((c) => !ids || ids.includes(c.campaign_id));
      if (ids && !rows.length) return { error: `No campaign with id ${ids.join(', ')}. Known: ${s.campaigns.map((c) => `${c.campaign_id}=${c.campaign_name}`).join(', ')}` };
      return { as_of: asOf, phase: s.phase, efficiency_metric: s.phase === 'pre-event' ? 'cost per confirmed registration' : 'cost per verified visitor', blended_attributed: { rates_pct: s.attributed.rates, cost_inr: s.attributed.costs }, campaigns: rows.map(compactCampaign) };
    }
    case 'get_time_series': {
      const series = timeSeries(ds, asOf, args?.campaign_id || null, args?.start_date);
      const metrics: string[] = (args?.metrics || ['newRegistrations']).filter((m: string) => m in (series[0] || {}));
      if (!metrics.length) return { error: 'Unknown metrics', available: Object.keys(series[0] || {}) };
      const flow = new Set(['newIdentified', 'newRegistrations', 'newVisitors', 'spend', 'impressions', 'clicks', 'lpSessions', 'cancellations']);
      if (args?.granularity === 'week') {
        const weeks = new Map<string, any>();
        for (const d of series) {
          const dt = new Date(`${d.date}T00:00:00Z`); dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
          const k = dt.toISOString().slice(0, 10);
          const w = weeks.get(k) || { week_start: k };
          for (const m of metrics) w[m] = flow.has(m) ? (w[m] || 0) + (d as any)[m] : (d as any)[m];
          weeks.set(k, w);
        }
        return { as_of: asOf, campaign_id: args?.campaign_id || 'all', granularity: 'week', note: 'Flow metrics summed per week; stock/cumulative metrics = value at week end.', rows: [...weeks.values()] };
      }
      const rows = series.map((d) => Object.fromEntries([['date', d.date], ...metrics.map((m) => [m, (d as any)[m]])]));
      return { as_of: asOf, campaign_id: args?.campaign_id || 'all', granularity: 'day', rows: rows.length > 100 ? rows.slice(-100) : rows, truncated_to_last_100_days: rows.length > 100 };
    }
    case 'get_diagnostics': return diagnostics(ds, asOf);
    case 'query_data': return runQuery(ds, args, asOf);
    case 'get_records': return sampleRecords(ds, args.table, args.filters, asOf, args.limit);
    case 'calculate': return calculate(String(args?.expression ?? ''));
    case 'list_tasks': {
      const end = endOfDay(asOf);
      let rows: Row[] = ds.tables.tasks.map((t): Row => ({ ...t, overdue: !!t.due_date && t.status !== 'done' && endOfDay(t.due_date) < end }));
      if (args?.status) rows = rows.filter((t) => t.status === args.status);
      if (args?.campaign_id) rows = rows.filter((t) => t.campaign_id === args.campaign_id);
      if (args?.owner_name) rows = rows.filter((t) => String(t.owner_name || '').toLowerCase().includes(String(args.owner_name).toLowerCase()));
      if (args?.overdue_only) rows = rows.filter((t) => t.overdue);
      return { as_of: asOf, count: rows.length, tasks: rows.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))) };
    }
    case 'simulate_budget': {
      const s = snapshot(ds, asOf);
      if (args?.optimise) return { mode: 'optimise', ...optimise(s, args.total_budget, args.elasticity) };
      const alloc: Record<string, number> = {};
      for (const a of args?.allocations || []) alloc[a.campaign_id] = Number(a.spend);
      return { mode: 'what-if', ...simulate(s, alloc, args?.elasticity) };
    }
    case 'get_data_dictionary': {
      const fg = ds.fieldGuide.filter((f: any) => !args?.table || String(f.source_table).startsWith(args.table));
      return {
        metric_definitions: {
          identified: 'Distinct person_id with person_type=external and first_seen_at ≤ as-of; attributed to first_campaign_id.',
          engaged_high_intent: 'Identified external people with a brochure_download, event_question_submitted or registration_start interaction.',
          registered: 'Distinct external people with a registration created ≤ as-of; attributed to the registration campaign_id.',
          confirmed: 'Registered people whose latest registration status version ≤ as-of is confirmed (also interested/waitlisted/cancelled).',
          verified_visitors: 'Distinct external people with ≥1 check-in where result=admitted AND verification=verified, ≤ as-of. Walk-ins without campaign are "Unattributed".',
          spend: 'Sum of net marketing_spend_inr (credits negative) for activity_date ≤ as-of.',
          show_rate: 'verified visitors who had a registration ÷ confirmed registrants (walk-ins excluded; only meaningful once the event has started).',
          health: 'SCALE: cost ≤0.8× blended and no stage >5pts below blend; FIX: cost ≥1.2× or a stage ≥8pts below; CUT: cost ≥1.6× blended; cost = per confirmed (pre-event) or per visitor (post-event).',
        },
        not_in_data: NOT_IN_DATA,
        fields: fg.slice(0, 120),
      };
    }
    case 'propose_task': {
      const camp = args.campaign_id ? ds.tables.campaigns.find((c) => c.campaign_id === args.campaign_id) : null;
      if (args.campaign_id && !camp) return { error: `Unknown campaign ${args.campaign_id}` };
      const payload = { title: args.title, description: args.description || '', campaign_id: camp?.campaign_id || null, owner_name: args.owner_name || camp?.owner_name || null, due_date: args.due_date || null, priority: args.priority || 'medium', status: 'todo', source: 'ai_copilot' };
      const a: PendingAction = { id: `PA-${Date.now()}-${ctx.pending.length}`, type: 'create_task', summary: `Create task “${payload.title}”${payload.owner_name ? ` for ${payload.owner_name}` : ''}${payload.due_date ? `, due ${payload.due_date}` : ''}`, payload };
      ctx.pending.push(a);
      return { status: 'awaiting_user_confirmation', pending_action_id: a.id, proposed: payload, instruction: 'Tell the user to click Confirm on the card to create it. Do not claim it was created.' };
    }
    case 'propose_campaign_update': {
      const camp = ds.tables.campaigns.find((c) => c.campaign_id === args.campaign_id);
      if (!camp) return { error: `Unknown campaign ${args.campaign_id}` };
      const changes: Record<string, any> = {};
      for (const k of ['status', 'planned_budget_inr', 'owner_name']) if (args[k] !== undefined && args[k] !== null && args[k] !== '') changes[k] = args[k];
      if (args.notes) changes.notes = args.notes;
      if (!Object.keys(changes).length) return { error: 'No changes specified' };
      const a: PendingAction = { id: `PA-${Date.now()}-${ctx.pending.length}`, type: 'update_campaign', summary: `Update ${camp.campaign_name}: ${Object.entries(changes).map(([k, v]) => `${k} → ${v}`).join(', ')}`, payload: { campaign_id: camp.campaign_id, changes, reason: args.reason } };
      ctx.pending.push(a);
      return { status: 'awaiting_user_confirmation', pending_action_id: a.id, current: { status: camp.status || 'active', planned_budget_inr: camp.planned_budget_inr ?? null, owner_name: camp.owner_name }, proposed: changes };
    }
    case 'propose_task_update': {
      const task = ds.tables.tasks.find((t) => t.task_id === args.task_id);
      if (!task) return { error: `Unknown task ${args.task_id}` };
      const changes: Record<string, any> = {};
      for (const k of ['status', 'due_date', 'owner_name', 'priority']) if (args[k]) changes[k] = args[k];
      if (!Object.keys(changes).length) return { error: 'No changes specified' };
      const a: PendingAction = { id: `PA-${Date.now()}-${ctx.pending.length}`, type: 'update_task', summary: `Update ${task.task_id} “${task.title}”: ${Object.entries(changes).map(([k, v]) => `${k} → ${v}`).join(', ')}`, payload: { task_id: task.task_id, changes } };
      ctx.pending.push(a);
      return { status: 'awaiting_user_confirmation', pending_action_id: a.id, current: task, proposed: changes };
    }
    default: return { error: `Unknown tool ${name}` };
  }
}

export function contextBrief(ds: Dataset, asOf: string) {
  const s = snapshot(ds, asOf);
  const owners = [...new Set(ds.tables.campaigns.map((c) => c.owner_name).concat(ds.tables.tasks.map((t) => t.owner_name)).filter(Boolean))];
  return {
    asOf, phase: s.phase, event: s.event, target: s.target,
    campaigns: s.campaigns.filter((c) => c.campaign_id !== UNATTRIBUTED).map((c) => `${c.campaign_id} ${c.campaign_name} (${c.channel ?? 'n/a'}, owner ${c.owner_name ?? 'n/a'}, status ${c.status})`),
    owners, source: s.dataSource,
  };
}
