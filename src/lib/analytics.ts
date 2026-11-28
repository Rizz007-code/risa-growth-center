// Analytics engine — the single source of truth for the dashboard AND the AI copilot tools.
// Metric definitions follow the dataset's source guidance (see README "Metric definitions").
import type { Row } from './sheets';
import type { Dataset } from './dataset';
import { getAssumptions } from './dataset';

const DAY = 86400000;
const IST = 5.5 * 3600000;
export const endOfDay = (date: string) => Date.parse(`${date}T23:59:59.999+05:30`);
export const istDate = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => istDate(endOfDay(date) + n * DAY);
const t = (s: any) => (s ? Date.parse(String(s).length === 10 ? `${s}T00:00:00+05:30` : String(s)) : NaN);
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? r1((100 * a) / b) : null);
const div = (a: number, b: number) => (b > 0 ? Math.round(a / b) : null);
const HIGH_INTENT = new Set(['brochure_download', 'event_question_submitted', 'registration_start']);
const STATUS_RANK: Record<string, number> = { confirmed: 4, waitlisted: 3, interested: 2, cancelled: 1 };
export const UNATTRIBUTED = 'UNATTRIBUTED';

/* ------------------------------------------------------------------ */
/* Preparation (cached per dataset version)                            */
/* ------------------------------------------------------------------ */
export interface Prepared {
  version: number;
  event: { name: string; historyStart: string; historyEnd: string; startsAt: string; endsAt: string; startMs: number; endMs: number };
  campaigns: Row[];
  campaignName: Map<string, string>;
  personType: Map<string, string>;
  people: { id: string; type: string; ms: number; campaign: string; source: string; name: string }[];
  daily: (Row & { date: string })[];
  interactions: { pid: string; campaign: string; type: string; ms: number }[];
  regs: { id: string; pid: string; campaign: string; ms: number; external: boolean }[];
  regById: Map<string, { id: string; pid: string; campaign: string; ms: number; external: boolean }>;
  history: { rid: string; status: string; ms: number; hid: string }[]; // sorted by time
  checkins: { pid: string; rid: string | null; campaign: string; ms: number; result: string; verification: string; source: string; external: boolean; type: string }[];
  targets: (Row & { ms: number })[];
  tasks: Row[];
  ds: Dataset;
}

const g = globalThis as any;
export function prepare(ds: Dataset): Prepared {
  if (g.__gcPrepared?.version === ds.version) return g.__gcPrepared;
  const T = ds.tables;
  const ev = T.event[0] || {};
  const campaigns = [...T.campaigns].sort((a, b) => String(a.campaign_id).localeCompare(String(b.campaign_id)));
  const campaignName = new Map<string, string>(campaigns.map((c) => [c.campaign_id, c.campaign_name]));
  for (const d of T.campaign_daily) if (d.campaign_id && !campaignName.has(d.campaign_id)) campaignName.set(d.campaign_id, d.campaign_name || d.campaign_id);
  const personType = new Map<string, string>(T.people.map((p) => [p.person_id, p.person_type]));
  const regs = T.registrations.map((r) => ({ id: r.registration_id, pid: r.person_id, campaign: r.campaign_id || UNATTRIBUTED, ms: t(r.registered_at), external: personType.get(r.person_id) === 'external' }));
  const regById = new Map(regs.map((r) => [r.id, r]));
  const p: Prepared = {
    version: ds.version,
    event: {
      name: ev.event_name || 'Festival', historyStart: ev.history_start || '2025-01-15', historyEnd: ev.history_end || '2025-04-20',
      startsAt: ev.event_starts_at, endsAt: ev.event_ends_at, startMs: t(ev.event_starts_at), endMs: t(ev.event_ends_at),
    },
    campaigns, campaignName, personType,
    people: T.people.map((x) => ({ id: x.person_id, type: x.person_type, ms: t(x.first_seen_at), campaign: x.first_campaign_id || UNATTRIBUTED, source: x.first_touch_source, name: x.person_name })),
    daily: T.campaign_daily.map((d) => ({ ...d, date: String(d.activity_date).slice(0, 10) })),
    interactions: T.lead_interactions.map((i) => ({ pid: i.person_id, campaign: i.campaign_id || UNATTRIBUTED, type: i.event_type, ms: t(i.occurred_at) })),
    regs, regById,
    history: T.registration_history.map((h) => ({ rid: h.registration_id, status: h.status, ms: t(h.effective_at), hid: h.history_id }))
      .sort((a, b) => a.ms - b.ms || String(a.hid).localeCompare(String(b.hid))),
    checkins: T.checkins.map((c) => {
      const reg = c.registration_id ? regById.get(c.registration_id) : undefined;
      return {
        pid: c.person_id, rid: c.registration_id || null, campaign: c.campaign_id || reg?.campaign || UNATTRIBUTED, ms: t(c.occurred_at),
        result: c.result, verification: c.verification, source: c.source, external: personType.get(c.person_id) === 'external', type: personType.get(c.person_id) || 'unknown',
      };
    }),
    targets: T.targets.map((x) => ({ ...x, ms: t(x.effective_at) })).sort((a, b) => a.ms - b.ms),
    tasks: T.tasks,
    ds,
  };
  g.__gcPrepared = p;
  return p;
}

/* ------------------------------------------------------------------ */
/* Snapshot                                                            */
/* ------------------------------------------------------------------ */
export interface Funnel {
  identified: number; engaged: number; optOuts: number; registered: number;
  confirmed: number; interested: number; waitlisted: number; cancelled: number; visitors: number; visitorsRegistered: number;
  spend: number; impressions: number; clicks: number; reach: number; lpSessions: number; regStartsAnon: number; activeDays: number;
}
const emptyFunnel = (): Funnel => ({ identified: 0, engaged: 0, optOuts: 0, registered: 0, confirmed: 0, interested: 0, waitlisted: 0, cancelled: 0, visitors: 0, visitorsRegistered: 0, spend: 0, impressions: 0, clicks: 0, reach: 0, lpSessions: 0, regStartsAnon: 0, activeDays: 0 });

export function targetAt(p: Prepared, end: number) {
  let cur: Row | null = null;
  for (const x of p.targets) if (x.ms <= end) cur = x;
  return cur;
}

export function statusAsOf(p: Prepared, end: number) {
  const st = new Map<string, string>();
  for (const h of p.history) { if (h.ms > end) break; st.set(h.rid, h.status); }
  return st;
}

/** Core per-campaign funnel as of the end of `asOf` (IST). Optional window start (inclusive date) for flow metrics. */
export function funnelByCampaign(p: Prepared, asOf: string, from?: string) {
  const end = endOfDay(asOf);
  const start = from ? endOfDay(addDays(from, -1)) : -Infinity;
  const m = new Map<string, Funnel>();
  const get = (c: string) => { if (!m.has(c)) m.set(c, emptyFunnel()); return m.get(c)!; };
  for (const c of p.campaigns) get(c.campaign_id);
  const total = emptyFunnel();
  const fromDate = from || '0000-00-00';
  for (const d of p.daily) {
    if (d.date > asOf || d.date < fromDate) continue;
    const f = get(d.campaign_id || UNATTRIBUTED);
    for (const [k, src] of [['spend', 'marketing_spend_inr'], ['impressions', 'impressions'], ['clicks', 'clicks'], ['reach', 'reported_reach'], ['lpSessions', 'landing_page_sessions'], ['regStartsAnon', 'registration_starts']] as const) {
      const v = Number(d[src]) || 0; (f as any)[k] += v; (total as any)[k] += v;
    }
    if ((Number(d.impressions) || 0) + (Number(d.clicks) || 0) > 0) f.activeDays++;
  }
  // identified external people (by fixed first campaign)
  const extPeople = new Map<string, string>();
  for (const x of p.people) {
    if (x.type !== 'external') continue;
    extPeople.set(x.id, x.campaign);
    if (x.ms <= end && x.ms > start) { get(x.campaign).identified++; total.identified++; }
  }
  // engagement / opt-outs (person-level, attributed to first campaign)
  const engaged = new Set<string>(), opted = new Set<string>();
  for (const i of p.interactions) {
    if (i.ms > end || i.ms <= start || !extPeople.has(i.pid)) continue;
    if (HIGH_INTENT.has(i.type)) engaged.add(i.pid);
    if (i.type === 'opted_out') opted.add(i.pid);
  }
  for (const pid of engaged) { get(extPeople.get(pid)!).engaged++; total.engaged++; }
  for (const pid of opted) { get(extPeople.get(pid)!).optOuts++; total.optOuts++; }
  // registrations (distinct external people; best current status per person)
  const st = statusAsOf(p, end);
  const personReg = new Map<string, { campaign: string; status: string; ms: number }>();
  for (const r of p.regs) {
    if (!r.external || r.ms > end) continue;
    const status = st.get(r.id) || 'interested';
    const prev = personReg.get(r.pid);
    if (!prev) personReg.set(r.pid, { campaign: r.campaign, status, ms: r.ms });
    else {
      const campaign = r.ms < prev.ms ? r.campaign : prev.campaign;
      personReg.set(r.pid, { campaign, status: STATUS_RANK[status] > STATUS_RANK[prev.status] ? status : prev.status, ms: Math.min(r.ms, prev.ms) });
    }
  }
  for (const v of personReg.values()) {
    if (v.ms <= start) {
      // registered before window: only status counts are "stock", skip flow
    } else { get(v.campaign).registered++; total.registered++; }
    if (!from) { const f = get(v.campaign); (f as any)[v.status]++; (total as any)[v.status]++; }
  }
  // verified unique external visitors
  const visitor = new Map<string, string>();
  for (const c of p.checkins) {
    if (c.ms > end || c.ms <= start || !c.external || c.result !== 'admitted' || c.verification !== 'verified') continue;
    if (!visitor.has(c.pid)) visitor.set(c.pid, c.campaign);
  }
  for (const [pid, c] of visitor) { const f = get(c); f.visitors++; total.visitors++; if (personReg.has(pid)) { f.visitorsRegistered++; total.visitorsRegistered++; } }
  return { byCampaign: m, total, personReg, visitor };
}

export interface Health { label: 'SCALE' | 'MAINTAIN' | 'FIX' | 'CUT' | 'NO DATA'; reasons: string[]; bottleneck: string | null; efficiencyRatio: number | null }

function rates(f: Funnel, postEvent: boolean) {
  return {
    identToReg: pct(f.registered, f.identified),
    regToConfirmed: pct(f.confirmed, f.registered),
    showRate: postEvent ? pct(f.visitorsRegistered, f.confirmed) : null, // registered visitors ÷ confirmed (walk-ins excluded)
    identToVisitor: postEvent ? pct(f.visitors, f.identified) : null,
    engagedShare: pct(f.engaged, f.identified),
    optOutRate: pct(f.optOuts, f.identified),
    ctr: pct(f.clicks, f.impressions),
    identPer100Clicks: pct(f.identified, f.clicks),
  };
}
function costs(f: Funnel) {
  return { perIdentified: div(f.spend, f.identified), perRegistration: div(f.spend, f.registered), perConfirmed: div(f.spend, f.confirmed), perVisitor: div(f.spend, f.visitors) };
}

const STAGES: [keyof ReturnType<typeof rates>, string, number][] = [
  ['identToReg', 'Identified → Registered', 1], ['regToConfirmed', 'Registered → Confirmed', 1], ['showRate', 'Confirmed → Attended', 1], ['optOutRate', 'Opt-out rate', -1],
];

export const MIN_SAMPLE = 50;
export function classify(f: Funnel, blended: Funnel, postEvent: boolean): Health {
  const cr = rates(f, postEvent), br = rates(blended, postEvent);
  const metric = postEvent ? 'perVisitor' : 'perConfirmed';
  const label = postEvent ? 'cost per verified visitor' : 'cost per confirmed registration';
  const c = costs(f)[metric], b = costs(blended)[metric];
  if (!f.spend && !f.identified && !f.registered) return { label: 'NO DATA', reasons: ['No activity recorded yet for this campaign.'], bottleneck: null, efficiencyRatio: null };
  const reasons: string[] = [];
  const ratio = c && b ? Math.round((c / b) * 100) / 100 : null;
  if (ratio !== null) reasons.push(`${label} ₹${c} vs blended ₹${b} (${ratio}×)`);
  else if (f.spend > 0) reasons.push(`₹${f.spend.toLocaleString('en-IN')} spent with no ${postEvent ? 'verified visitors' : 'confirmed registrations'} yet`);
  let worstGap = 0, bottleneck: string | null = null;
  for (const [k, name, dir] of STAGES) {
    const a = cr[k], bb = br[k];
    if (a === null || bb === null) continue;
    const gap = (a - bb) * dir;
    if (gap < worstGap) { worstGap = gap; bottleneck = name; }
    if (gap <= -5) reasons.push(`${name} ${a}% vs blended ${bb}% (${r1(a - bb) > 0 ? '+' : ''}${r1(a - bb)} pts)`);
  }
  if (worstGap > -3) bottleneck = null;
  let lab: Health['label'] = 'MAINTAIN';
  if ((ratio !== null && ratio >= 1.6) || (ratio === null && f.spend > 5000)) lab = 'CUT';
  else if ((ratio !== null && ratio >= 1.2) || worstGap <= -8) lab = 'FIX';
  else if (ratio !== null && ratio <= 0.8 && worstGap > -5) lab = 'SCALE';
  // Minimum-sample guard: don't make scale/stop calls on noise.
  const n = postEvent ? f.visitors : f.confirmed;
  if (n < MIN_SAMPLE && f.spend < 20000 && (lab === 'CUT' || lab === 'SCALE')) {
    reasons.push(`low sample (${n} ${postEvent ? 'visitors' : 'confirmed'} < ${MIN_SAMPLE}): keep testing before a ${lab} call`);
    lab = lab === 'CUT' ? 'FIX' : 'MAINTAIN';
  }
  return { label: lab, reasons, bottleneck, efficiencyRatio: ratio };
}

export function snapshot(ds: Dataset, asOf: string) {
  const base = buildSnapshot(ds, asOf);
  return { ...base, insights: insights(base) };
}
export type Snapshot = ReturnType<typeof snapshot>;
type SnapBase = ReturnType<typeof buildSnapshot>;

function buildSnapshot(ds: Dataset, asOf: string) {
  const p = prepare(ds);
  const a = getAssumptions(ds);
  const end = endOfDay(asOf);
  const phase = end < p.event.startMs ? 'pre-event' : end <= endOfDay(istDate(p.event.endMs)) ? 'live' : 'post-event';
  const postEvent = phase !== 'pre-event';
  const { byCampaign, total } = funnelByCampaign(p, asOf);
  const last7 = funnelByCampaign(p, asOf, addDays(asOf, -6)).byCampaign;
  const prev7 = funnelByCampaign(p, addDays(asOf, -7), addDays(asOf, -13)).byCampaign;
  const target = targetAt(p, end);

  const attributedTotal = emptyFunnel();
  for (const [cid, f] of byCampaign) if (cid !== UNATTRIBUTED) for (const k of Object.keys(f) as (keyof Funnel)[]) attributedTotal[k] += f[k];

  const campaignRows = [...byCampaign.entries()].map(([cid, f]) => {
    const c = p.campaigns.find((x) => x.campaign_id === cid);
    const l7 = last7.get(cid) || emptyFunnel(), p7 = prev7.get(cid) || emptyFunnel();
    return {
      campaign_id: cid,
      campaign_name: cid === UNATTRIBUTED ? 'Unattributed / walk-in' : p.campaignName.get(cid) || cid,
      channel: c?.channel ?? null, owner_name: c?.owner_name ?? null, status: c?.status || 'active',
      planned_budget_inr: c?.planned_budget_inr ?? null, notes: c?.notes ?? null,
      planned_start_at: c?.planned_start_at ?? null, planned_end_at: c?.planned_end_at ?? null, target_audience: c?.target_audience ?? null, objective: c?.objective ?? null,
      ...f,
      rates: cid === UNATTRIBUTED ? (Object.fromEntries(Object.keys(rates(f, postEvent)).map((k) => [k, null])) as ReturnType<typeof rates>) : rates(f, postEvent),
      costs: cid === UNATTRIBUTED ? { perIdentified: null, perRegistration: null, perConfirmed: null, perVisitor: null } : costs(f),
      last7: { registered: l7.registered, identified: l7.identified, spend: l7.spend, visitors: l7.visitors },
      prev7: { registered: p7.registered, identified: p7.identified, spend: p7.spend, visitors: p7.visitors },
      health: cid === UNATTRIBUTED ? { label: 'NO DATA', reasons: ['Walk-ins / unattributed records have no campaign or spend.'], bottleneck: null, efficiencyRatio: null } as Health : classify(f, attributedTotal, postEvent),
      budgetUsedPct: c?.planned_budget_inr ? pct(f.spend, Number(c.planned_budget_inr)) : null,
    };
  }).filter((c) => c.campaign_id !== UNATTRIBUTED || c.identified + c.visitors + c.registered > 0);

  const budget = target ? Number(target.marketing_budget_inr) : null;
  const goals = target ? {
    identified: Number(target.identified_external_people_goal), registered: Number(target.registration_goal), visitors: Number(target.unique_external_visitors_goal),
  } : null;

  const proj = projection(p, asOf, total, a, phase);
  const dq = dataQuality(p, asOf);
  return {
    asOf, phase, generatedAt: new Date().toISOString(),
    event: p.event,
    target: target ? { version: target.target_version, effective_at: target.effective_at, goals, budget } : null,
    totals: { ...total, rates: rates(total, postEvent), costs: costs(total) },
    attributed: { ...attributedTotal, rates: rates(attributedTotal, postEvent), costs: costs(attributedTotal) },
    progress: goals ? {
      identified: pct(total.identified, goals.identified), registered: pct(total.registered, goals.registered), visitors: pct(total.visitors, goals.visitors),
      budgetUsed: budget ? pct(total.spend, budget) : null,
    } : null,
    campaigns: campaignRows,
    projection: proj,
    dataQuality: dq,
    assumptions: a,
    dataSource: { label: ds.meta.sourceLabel, importedAt: ds.meta.importedAt, storage: ds.meta.storage, persistent: ds.meta.persistent, version: ds.version },
  };
}

function projection(p: Prepared, asOf: string, total: Funnel, a: ReturnType<typeof getAssumptions>, phase: string) {
  const end = endOfDay(asOf);
  const eventDate = istDate(p.event.startMs);
  const daysToEvent = Math.max(0, Math.round((endOfDay(eventDate) - end) / DAY) - 1); // full days before event day
  const win = funnelByCampaign(p, asOf, addDays(asOf, -13)).total;
  const regPerDay = r1(win.registered / 14);
  const spendPerDay = Math.round(win.spend / 14);
  if (phase !== 'pre-event') {
    return {
      method: 'actual', daysToEvent: 0, regPerDay, spendPerDay,
      registrations: total.registered, confirmed: total.confirmed, visitors: total.visitors, spend: total.spend,
      showRateUsed: pct(total.visitorsRegistered, total.confirmed), walkinsUsed: total.visitors - total.visitorsRegistered, requiredRegPerDay: null,
      note: 'Event has started: figures are actuals, not projections.',
    };
  }
  const projRegs = Math.round(total.registered + regPerDay * daysToEvent);
  const confirmShare = total.registered ? total.confirmed / total.registered : 0.9;
  const projConfirmed = Math.round(projRegs * confirmShare);
  const projVisitors = Math.round(projConfirmed * a.show_rate + a.walkin_estimate);
  const target = targetAt(p, end);
  const goalRegs = target ? Number(target.registration_goal) : null;
  return {
    method: 'run-rate', daysToEvent, regPerDay, spendPerDay,
    registrations: projRegs, confirmed: projConfirmed, visitors: projVisitors,
    spend: Math.round(total.spend + spendPerDay * (daysToEvent + 2)),
    showRateUsed: r1(a.show_rate * 100), walkinsUsed: a.walkin_estimate,
    requiredRegPerDay: goalRegs && daysToEvent ? r1(Math.max(0, goalRegs - total.registered) / daysToEvent) : null,
    note: `Assumes last-14-day registration pace (${regPerDay}/day) continues to the event, the current confirmed share (${Math.round(confirmShare * 100)}%) holds, a ${Math.round(a.show_rate * 100)}% show rate and ${a.walkin_estimate} walk-ins (editable assumptions).`,
  };
}

function dataQuality(p: Prepared, asOf: string) {
  const end = endOfDay(asOf);
  const nonExternal: Record<string, number> = {};
  for (const x of p.people) if (x.type !== 'external') nonExternal[x.type] = (nonExternal[x.type] || 0) + 1;
  let denied = 0, pending = 0, unverified = 0, nonExternalAdmits = 0, manual = 0, repeatAdmissions = 0;
  const seen = new Set<string>();
  for (const c of p.checkins) {
    if (c.ms > end) continue;
    if (c.result === 'denied') denied++;
    if (c.result === 'pending') pending++;
    if (c.verification !== 'verified') unverified++;
    if (c.result === 'admitted' && c.verification === 'verified') {
      if (!c.external) nonExternalAdmits++;
      else if (seen.has(c.pid)) repeatAdmissions++; else seen.add(c.pid);
      if (c.source === 'manual') manual++;
    }
  }
  const credits = p.daily.filter((d) => d.date <= asOf && Number(d.marketing_spend_inr) < 0);
  const histRegs = new Set(p.history.map((h) => h.rid));
  return {
    duplicatesRemoved: p.ds.meta.duplicatesRemoved,
    nonExternalPeople: nonExternal,
    checkins: { denied, pending, unverified, nonExternalAdmits, repeatAdmissionsSamePerson: repeatAdmissions, manualAdmits: manual },
    spendCredits: { rows: credits.length, totalInr: credits.reduce((s, d) => s + Number(d.marketing_spend_inr), 0) },
    walkInPeople: p.people.filter((x) => x.source === 'walk_in' && x.ms <= end).length,
    registrationsWithoutHistory: p.regs.filter((r) => !histRegs.has(r.id)).length,
    notes: [
      'Daily impressions/clicks/reach/sessions are anonymous event counts, not unique people; summed reach is not unique reach.',
      'Visitors = distinct external people with an admitted + verified check-in; repeat admissions count once.',
      'Attribution = recorded source campaign (first-touch for people, acquisition source for registrations, check-in campaign for visitors).',
      'Spend is net ledger amount (negative rows are vendor credits).',
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Insights (rule-based diagnosis shown on the dashboard)              */
/* ------------------------------------------------------------------ */
export interface Insight { id: string; severity: 'critical' | 'warning' | 'positive' | 'info'; title: string; detail: string; campaign_id?: string; action?: { title: string; owner_name?: string | null; campaign_id?: string | null; priority: string } }
function insights(s: SnapBase): Insight[] {
  const out: Insight[] = [];
  const fmt = (n: number) => n.toLocaleString('en-IN');
  const post = s.phase !== 'pre-event';
  if (s.target?.goals) {
    const g = s.target.goals;
    const regGap = g.registered - s.totals.registered;
    if (!post && s.projection.method === 'run-rate') {
      const pv = s.projection.visitors;
      out.push({
        id: 'proj-visitors', severity: pv >= g.visitors ? 'positive' : pv >= 0.9 * g.visitors ? 'warning' : 'critical',
        title: `Projected ${fmt(pv)} verified visitors vs goal ${fmt(g.visitors)}`,
        detail: `${s.projection.note} Registrations needed per day to hit the registration goal: ${s.projection.requiredRegPerDay ?? '–'} (current pace ${s.projection.regPerDay}/day).`,
      });
    } else {
      out.push({
        id: 'goal-visitors', severity: s.totals.visitors >= g.visitors ? 'positive' : 'warning',
        title: `${fmt(s.totals.visitors)} verified visitors = ${s.progress?.visitors}% of goal (${fmt(g.visitors)})`,
        detail: `Registered ${fmt(s.totals.registered)} of ${fmt(g.registered)} goal${regGap > 0 ? ` (short by ${fmt(regGap)})` : ''}; ${fmt(s.totals.confirmed)} confirmed. Show rate (confirmed → attended) ${s.totals.rates.showRate ?? '–'}%.`,
      });
    }
    if (s.target.budget) {
      const used = s.totals.spend / s.target.budget;
      out.push({ id: 'budget', severity: used > 1 ? 'critical' : used > 0.9 ? 'warning' : 'info', title: `Spend ₹${fmt(s.totals.spend)} = ${Math.round(used * 100)}% of ₹${fmt(s.target.budget)} budget`, detail: `Projected spend by event: ₹${fmt(s.projection.spend)}.` });
    }
  }
  const camps = s.campaigns.filter((c) => c.campaign_id !== UNATTRIBUTED && c.health.label !== 'NO DATA');
  for (const c of camps.filter((c) => c.health.label === 'CUT' || c.health.label === 'FIX')) {
    out.push({
      id: `fix-${c.campaign_id}`, severity: c.health.label === 'CUT' ? 'critical' : 'warning', campaign_id: c.campaign_id,
      title: `${c.campaign_name}: ${c.health.label === 'CUT' ? 'cut or restructure' : 'fix'}${c.health.bottleneck ? ` — bottleneck at ${c.health.bottleneck}` : ''}`,
      detail: c.health.reasons.join('; ') + '.',
      action: { title: c.health.label === 'CUT' ? `Reduce ${c.campaign_name} budget and move spend to top-efficiency channels` : `Diagnose ${c.health.bottleneck || 'efficiency'} for ${c.campaign_name}`, owner_name: c.owner_name, campaign_id: c.campaign_id, priority: 'high' },
    });
  }
  const scale = camps.filter((c) => c.health.label === 'SCALE').sort((a, b) => (a.health.efficiencyRatio ?? 9) - (b.health.efficiencyRatio ?? 9));
  if (scale.length) {
    const top = scale.slice(0, 3);
    out.push({
      id: 'scale', severity: 'positive', title: `Scale candidates: ${top.map((c) => c.campaign_name).join(', ')}`,
      detail: top.map((c) => `${c.campaign_name} ${c.health.reasons[0]}`).join('; ') + '.',
      action: { title: `Shift budget toward ${top[0].campaign_name}`, owner_name: top[0].owner_name, campaign_id: top[0].campaign_id, priority: 'medium' },
    });
  }
  // momentum
  const drops = post ? [] : camps.filter((c) => c.prev7.registered >= 10 && c.last7.registered < 0.7 * c.prev7.registered);
  for (const c of drops) out.push({ id: `drop-${c.campaign_id}`, severity: 'warning', campaign_id: c.campaign_id, title: `${c.campaign_name}: registrations down ${Math.round(100 - (100 * c.last7.registered) / c.prev7.registered)}% week-over-week`, detail: `${c.last7.registered} in last 7 days vs ${c.prev7.registered} the 7 days before (spend ₹${fmt(c.last7.spend)} vs ₹${fmt(c.prev7.spend)}).` });
  return out;
}

/* ------------------------------------------------------------------ */
/* Time series                                                         */
/* ------------------------------------------------------------------ */
export function timeSeries(ds: Dataset, asOf: string, campaignId?: string | null, from?: string) {
  const p = prepare(ds);
  const start = from || p.event.historyStart;
  const days: string[] = [];
  for (let d = start; d <= asOf; d = addDays(d, 1)) days.push(d);
  const idx = new Map(days.map((d, i) => [d, i]));
  const z = () => days.map(() => 0);
  const S = { identified: z(), registrations: z(), visitors: z(), spend: z(), impressions: z(), clicks: z(), lpSessions: z(), cancellations: z() };
  const want = (c: string) => !campaignId || c === campaignId;
  const end = endOfDay(asOf);
  const startMs = endOfDay(addDays(start, -1));
  const dayOf = (ms: number) => (ms <= startMs ? 0 : idx.get(istDate(ms)));
  for (const d of p.daily) {
    if (!want(d.campaign_id) || d.date > asOf) continue;
    const i = d.date < start ? 0 : idx.get(d.date); if (i === undefined) continue;
    S.spend[i] += Number(d.marketing_spend_inr) || 0; S.impressions[i] += Number(d.impressions) || 0; S.clicks[i] += Number(d.clicks) || 0; S.lpSessions[i] += Number(d.landing_page_sessions) || 0;
  }
  for (const x of p.people) if (x.type === 'external' && want(x.campaign) && x.ms <= end) { const i = dayOf(x.ms); if (i !== undefined) S.identified[i]++; }
  const firstReg = new Map<string, { ms: number; campaign: string }>();
  for (const r of p.regs) if (r.external && r.ms <= end) { const prev = firstReg.get(r.pid); if (!prev || r.ms < prev.ms) firstReg.set(r.pid, { ms: r.ms, campaign: r.campaign }); }
  for (const v of firstReg.values()) if (want(v.campaign)) { const i = dayOf(v.ms); if (i !== undefined) S.registrations[i]++; }
  const seen = new Set<string>();
  for (const c of [...p.checkins].sort((a, b) => a.ms - b.ms)) {
    if (c.ms > end || !c.external || c.result !== 'admitted' || c.verification !== 'verified' || seen.has(c.pid)) continue;
    seen.add(c.pid); if (!want(c.campaign)) continue; const i = dayOf(c.ms); if (i !== undefined) S.visitors[i]++;
  }
  // confirmed stock per day (status replay)
  const confirmed = z();
  const status = new Map<string, string>();
  let conf = 0, hi = 0;
  const regOk = (rid: string) => { const r = p.regById.get(rid); return !!r && r.external && want(r.campaign); };
  for (let i = 0; i < days.length; i++) {
    const dayEnd = endOfDay(days[i]);
    while (hi < p.history.length && p.history[hi].ms <= dayEnd) {
      const h = p.history[hi++];
      if (!regOk(h.rid)) continue;
      const prev = status.get(h.rid);
      if (prev === 'confirmed') conf--;
      if (h.status === 'confirmed') conf++;
      if (h.status === 'cancelled' && prev !== 'cancelled') { const k = h.ms <= startMs ? 0 : i; S.cancellations[k]++; }
      status.set(h.rid, h.status);
    }
    confirmed[i] = conf;
  }
  let ci = 0, cr = 0, cv = 0, cs = 0;
  return days.map((d, i) => {
    ci += S.identified[i]; cr += S.registrations[i]; cv += S.visitors[i]; cs += S.spend[i];
    const tg = campaignId ? null : targetAt(p, endOfDay(d));
    return {
      date: d, newIdentified: S.identified[i], newRegistrations: S.registrations[i], newVisitors: S.visitors[i], spend: S.spend[i], impressions: S.impressions[i], clicks: S.clicks[i], lpSessions: S.lpSessions[i], cancellations: S.cancellations[i],
      identified: ci, registrations: cr, confirmed: confirmed[i], visitors: cv, cumulativeSpend: cs,
      registrationGoal: tg ? Number(tg.registration_goal) : null, visitorGoal: tg ? Number(tg.unique_external_visitors_goal) : null, identifiedGoal: tg ? Number(tg.identified_external_people_goal) : null, budget: tg ? Number(tg.marketing_budget_inr) : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Diagnostics: leading indicators, recoverable leads, drivers         */
/* ------------------------------------------------------------------ */
export function diagnostics(ds: Dataset, asOf: string) {
  const p = prepare(ds);
  const end = endOfDay(asOf);
  const { personReg, visitor } = funnelByCampaign(p, asOf);
  const events = new Map<string, Set<string>>();
  for (const i of p.interactions) { if (i.ms > end) continue; if (!events.has(i.pid)) events.set(i.pid, new Set()); events.get(i.pid)!.add(i.type); }
  const postEvent = end >= p.event.startMs;
  const confirmed = [...personReg.entries()].filter(([, v]) => v.status === 'confirmed');
  const signal = (name: string, label: string) => {
    const withS = confirmed.filter(([pid]) => events.get(pid)?.has(name));
    const without = confirmed.filter(([pid]) => !events.get(pid)?.has(name));
    const show = (arr: typeof confirmed) => (postEvent ? pct(arr.filter(([pid]) => visitor.has(pid)).length, arr.length) : null);
    return { signal: label, confirmedWith: withS.length, confirmedWithout: without.length, showRateWith: show(withS), showRateWithout: show(without) };
  };
  const leadingIndicators = [
    signal('brochure_download', 'Downloaded brochure'), signal('event_question_submitted', 'Submitted a question'),
    signal('nurture_email_opened', 'Opened nurture email'), signal('nurture_email_clicked', 'Clicked nurture email'), signal('opted_out', 'Opted out of messages'),
  ];
  const eventDay = p.event.startMs;
  const bucket = (ms: number) => { const d = (eventDay - ms) / DAY; return d <= 7 ? '0–7 days' : d <= 21 ? '8–21 days' : d <= 42 ? '22–42 days' : '43+ days'; };
  const leadTime = ['0–7 days', '8–21 days', '22–42 days', '43+ days'].map((b) => {
    const arr = confirmed.filter(([, v]) => bucket(v.ms) === b);
    return { leadTime: b, confirmed: arr.length, showRate: postEvent ? pct(arr.filter(([pid]) => visitor.has(pid)).length, arr.length) : null };
  });
  // recoverable leads
  const extIdentified = p.people.filter((x) => x.type === 'external' && x.ms <= end);
  const registered = new Set(personReg.keys());
  const byCamp: Record<string, { campaign: string; identifiedNotRegistered: number; abandonedForm: number; optedOut: number }> = {};
  for (const x of extIdentified) {
    if (registered.has(x.id)) continue;
    const c = x.campaign; byCamp[c] ||= { campaign: c === UNATTRIBUTED ? 'Unattributed' : p.campaignName.get(c) || c, identifiedNotRegistered: 0, abandonedForm: 0, optedOut: 0 };
    const ev = events.get(x.id);
    if (x.source === 'walk_in' || x.source === 'event_access') continue;
    byCamp[c].identifiedNotRegistered++;
    if (ev?.has('registration_start') && !ev?.has('opted_out')) byCamp[c].abandonedForm++;
    if (ev?.has('opted_out')) byCamp[c].optedOut++;
  }
  const statusCounts = { waitlisted: 0, cancelled: 0, interested: 0 };
  for (const v of personReg.values()) if (v.status in statusCounts) (statusCounts as any)[v.status]++;
  // gate load
  const hourly = new Map<string, number>();
  for (const c of p.checkins) if (c.ms <= end && c.result === 'admitted') { const k = new Date(c.ms + IST).toISOString().slice(0, 13).replace('T', ' ') + ':00'; hourly.set(k, (hourly.get(k) || 0) + 1); }
  const peakHours = [...hourly.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hour, admissions]) => ({ hour, admissions }));
  return {
    asOf, postEvent,
    leadingIndicators, leadTime,
    recoverableLeads: Object.values(byCamp).filter((x) => x.identifiedNotRegistered > 0).sort((a, b) => b.abandonedForm - a.abandonedForm),
    pipelineAtRisk: statusCounts,
    peakHours,
    caveat: postEvent ? 'Show-rate comparisons are correlations within this dataset, not proof of causal lift.' : 'Show rates are unknown before the event; use high-intent share as the leading indicator.',
  };
}

/* ------------------------------------------------------------------ */
/* Budget planner (diminishing-returns response curves)                */
/* ------------------------------------------------------------------ */
export function simulate(s: SnapBase, allocation: Record<string, number>, elasticity?: number) {
  const e = elasticity ?? s.assumptions.spend_elasticity;
  const post = s.phase !== 'pre-event';
  const show = s.assumptions.show_rate;
  const rows = s.campaigns.filter((c) => c.campaign_id !== UNATTRIBUTED).map((c) => {
    const baseSpend = c.spend;
    const baseOutcome = post ? c.visitors : Math.round(c.confirmed * show);
    const newSpend = allocation[c.campaign_id] ?? baseSpend;
    let outcome: number | null;
    if (baseSpend <= 0) outcome = newSpend === 0 ? baseOutcome : null;
    else outcome = Math.round(baseOutcome * Math.pow(Math.max(0, newSpend) / baseSpend, 1 - e));
    return { campaign_id: c.campaign_id, campaign_name: c.campaign_name, baseSpend, newSpend, baseOutcome, outcome, delta: outcome === null ? null : outcome - baseOutcome, cpaNew: outcome ? Math.round(newSpend / outcome) : null };
  });
  const sum = (k: 'baseSpend' | 'newSpend' | 'baseOutcome' | 'outcome') => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  return {
    outcomeMetric: post ? 'verified visitors (replayed with new spend)' : `expected visitors (confirmed × ${Math.round(show * 100)}% show rate)`,
    elasticity: e, rows,
    totals: { baseSpend: sum('baseSpend'), newSpend: sum('newSpend'), baseOutcome: sum('baseOutcome'), outcome: sum('outcome'), delta: sum('outcome') - sum('baseOutcome') },
    unmodelled: rows.filter((r) => r.outcome === null).map((r) => r.campaign_name),
    method: `outcome_new = outcome_now × (spend_new / spend_now)^(1 − ${e}). Elasticity ${e} encodes diminishing returns: doubling spend yields ${Math.round(Math.pow(2, 1 - e) * 100) / 100}× the outcome. Directional, not causal.`,
  };
}

/** Greedy optimiser: reallocates a fixed total in ₹1,000 steps, each campaign bounded to [50%, 200%] of current spend. */
export function optimise(s: SnapBase, total?: number, elasticity?: number) {
  const camps = s.campaigns.filter((c) => c.campaign_id !== UNATTRIBUTED && c.spend > 0 && c.status !== 'stopped');
  const budget = total ?? camps.reduce((a, c) => a + c.spend, 0);
  const alloc: Record<string, number> = {};
  for (const c of camps) alloc[c.campaign_id] = Math.round(c.spend * 0.5 / 1000) * 1000;
  let left = budget - Object.values(alloc).reduce((a, b) => a + b, 0);
  const e = elasticity ?? s.assumptions.spend_elasticity;
  const post = s.phase !== 'pre-event';
  const base = (c: (typeof camps)[number]) => (post ? c.visitors : c.confirmed * s.assumptions.show_rate);
  const out = (c: (typeof camps)[number], spend: number) => base(c) * Math.pow(spend / c.spend, 1 - e);
  while (left >= 1000) {
    let best: string | null = null, bestGain = -1;
    for (const c of camps) {
      const a = alloc[c.campaign_id];
      if (a + 1000 > c.spend * 2) continue;
      const gain = out(c, a + 1000) - out(c, a);
      if (gain > bestGain) { bestGain = gain; best = c.campaign_id; }
    }
    if (!best) break;
    alloc[best] += 1000; left -= 1000;
  }
  return simulate(s, alloc, elasticity);
}
