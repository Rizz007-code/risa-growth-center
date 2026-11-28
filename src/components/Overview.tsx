'use client';
import React, { useState } from 'react';
import { ResponsiveContainer, ComposedChart, Line, Area, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { useApp, useFetch, fmt, inr, pctf, Kpi, Badge, Loading, api, Modal, Field } from './ui';
import { TaskModal } from './Tasks';

export default function Overview({ goto }: { goto: (t: string) => void }) {
  const { asOf, version } = useApp();
  const { data: s, error } = useFetch<any>(`/api/snapshot?asOf=${asOf}`, [version]);
  const { data: ts } = useFetch<any>(`/api/series?asOf=${asOf}`, [version]);
  const [taskDraft, setTaskDraft] = useState<any>(null);
  const [editAssumptions, setEditAssumptions] = useState(false);
  const [metric, setMetric] = useState<'registrations' | 'visitors' | 'identified' | 'spend'>('registrations');

  if (error) return <div className="empty">{error}</div>;
  if (!s) return <Loading />;
  const g = s.target?.goals || {};
  const T = s.totals;
  const post = s.phase !== 'pre-event';
  const funnel = [
    ['Identified', T.identified, 'Distinct external people first seen ≤ as-of'],
    ['Engaged (high intent)', T.engaged, 'Brochure download, question or registration start'],
    ['Registered', T.registered, 'Distinct external people with a registration'],
    ['Confirmed', T.confirmed, 'Latest registration status = confirmed'],
    ['Verified visitors', T.visitors, 'Admitted + verified check-in, distinct external people'],
  ] as [string, number, string][];
  const max = Math.max(...funnel.map((f) => f[1]), 1);

  const series = (ts?.series || []).map((d: any) => ({
    date: d.date.slice(5),
    registrations: d.registrations, confirmed: d.confirmed, registrationGoal: d.registrationGoal,
    visitors: d.visitors, visitorGoal: d.visitorGoal,
    identified: d.identified, identifiedGoal: d.identifiedGoal,
    spend: d.cumulativeSpend, budget: d.budget,
  }));
  const lines: Record<string, [string, string, string][]> = {
    registrations: [['registrations', 'Registered (cum.)', '#4f46e5'], ['confirmed', 'Confirmed (current)', '#10b981'], ['registrationGoal', 'Registration goal', '#ef4444']],
    visitors: [['visitors', 'Verified visitors (cum.)', '#4f46e5'], ['visitorGoal', 'Visitor goal', '#ef4444']],
    identified: [['identified', 'Identified (cum.)', '#4f46e5'], ['identifiedGoal', 'Identified goal', '#ef4444']],
    spend: [['spend', 'Cumulative spend ₹', '#4f46e5'], ['budget', 'Approved budget ₹', '#ef4444']],
  };

  return (
    <div className="grid">
      <div className="section-title">
        <h1>Overview</h1>
        <Badge k={post ? 'positive' : 'info'}>{s.phase}</Badge>
        <p>{s.target ? `${s.target.version} (effective ${String(s.target.effective_at).slice(0, 10)})` : 'No target version active yet'} · data: {s.dataSource.label}</p>
      </div>

      <div className="grid g6">
        <Kpi label="Verified visitors" value={fmt(T.visitors)} progress={s.progress?.visitors} foot={g.visitors ? `Goal ${fmt(g.visitors)}${!post ? ` · projected ${fmt(s.projection.visitors)}` : ''}` : ''} hint="Distinct external people with admitted + verified check-in" />
        <Kpi label="Registered" value={fmt(T.registered)} progress={s.progress?.registered} foot={g.registered ? `Goal ${fmt(g.registered)}${!post ? ` · projected ${fmt(s.projection.registrations)}` : ''}` : ''} />
        <Kpi label="Identified people" value={fmt(T.identified)} progress={s.progress?.identified} foot={g.identified ? `Goal ${fmt(g.identified)}` : ''} />
        <Kpi label="Confirmed now" value={fmt(T.confirmed)} foot={`${fmt(T.waitlisted)} waitlisted · ${fmt(T.cancelled)} cancelled · ${fmt(T.interested)} interested`} />
        <Kpi label="Spend vs budget" value={inr(T.spend)} progress={s.progress?.budgetUsed} foot={s.target?.budget ? `Budget ${inr(s.target.budget)} · proj. ${inr(s.projection.spend)}` : ''} />
        <Kpi label={post ? 'Cost / verified visitor' : 'Cost / confirmed reg.'} value={inr(post ? T.costs.perVisitor : T.costs.perConfirmed)} foot={`Cost / registration ${inr(T.costs.perRegistration)} · / identified ${inr(T.costs.perIdentified)}`} />
      </div>

      <div className="grid g3">
        <div className="card span2">
          <div className="card-h"><h2>Progress vs target</h2><span className="sub">goal line steps when the target version changes</span><div className="spacer" />
            <div className="row">{(['registrations', 'visitors', 'identified', 'spend'] as const).map((m) => <button key={m} className={`btn sm ${metric === m ? 'primary' : ''}`} onClick={() => setMetric(m)}>{m}</button>)}</div>
          </div>
          <div style={{ height: 270 }}>
            <ResponsiveContainer>
              <ComposedChart data={series} margin={{ left: 0, right: 10, top: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--muted)' }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={60} tickFormatter={(v) => fmt(v)} />
                <Tooltip formatter={(v: any) => fmt(v)} contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {lines[metric].map(([k, name, color], i) => i === 0
                  ? <Area isAnimationActive={false} key={k} type="monotone" dataKey={k} name={name} stroke={color} fill={color} fillOpacity={0.12} strokeWidth={2} dot={false} />
                  : <Line isAnimationActive={false} key={k} type={k.includes('Goal') || k === 'budget' ? 'stepAfter' : 'monotone'} dataKey={k} name={name} stroke={color} strokeDasharray={k.includes('Goal') || k === 'budget' ? '5 4' : undefined} dot={false} strokeWidth={2} />)}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>Identified-people funnel</h2></div>
          {funnel.map(([name, v, hint], i) => (
            <div className="funnel-row" key={name} title={hint} style={{ gridTemplateColumns: '120px 1fr 52px 54px' }}>
              <span>{name}</span>
              <div className="fbar" style={{ width: `${(100 * v) / max}%`, opacity: 1 - i * 0.12 }} />
              <b className="right">{fmt(v)}</b>
              <span className="conv">{i > 0 && funnel[i - 1][1] ? `${fmt((100 * v) / funnel[i - 1][1], 1)}%` : ''}</span>
            </div>
          ))}
          <div className="small muted" style={{ marginTop: 10 }}>
            Anonymous top-of-funnel (events, not people): {fmt(T.impressions)} impressions · {fmt(T.clicks)} clicks (CTR {pctf(T.rates.ctr)}) · {fmt(T.lpSessions)} landing sessions · {fmt(T.regStartsAnon)} form starts.
          </div>
          {!post && <div className="small muted" style={{ marginTop: 6 }}>Confirmed → attended is unknown until the event; projections use a {fmt(s.assumptions.show_rate * 100)}% show-rate assumption.</div>}
          {post && <div className="small" style={{ marginTop: 6 }}>Show rate (confirmed registrants who attended): <b>{pctf(T.rates.showRate)}</b> ({fmt(T.visitorsRegistered)} of {fmt(T.confirmed)}). Visitors also include {fmt(T.visitors - T.visitorsRegistered)} unregistered walk-ins, so the last funnel step is not a pure conversion.</div>}
        </div>
      </div>

      <div className="grid g3">
        <div className="card span2">
          <div className="card-h"><h2>What needs attention</h2><span className="sub">rule-based diagnosis · thresholds in README</span></div>
          <div className="grid">
            {s.insights.map((i: any) => (
              <div key={i.id} className={`insight ${i.severity}`}>
                <div className="row"><span className="t">{i.title}</span><div className="spacer" />
                  {i.action && <button className="btn sm" onClick={() => setTaskDraft({ title: i.action.title, description: `${i.title}. ${i.detail}`, campaign_id: i.action.campaign_id, owner_name: i.action.owner_name, priority: i.action.priority, linked_insight: i.id })}>＋ Task</button>}
                  <AskBtn q={`Explain this and recommend what to do: "${i.title}" (as of ${asOf}).`} />
                </div>
                <div className="d">{i.detail}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>{post ? 'Outcome' : 'Projection to event day'}</h2><div className="spacer" /><button className="btn sm" onClick={() => setEditAssumptions(true)}>Assumptions</button></div>
          <table className="t">
            <tbody>
              <tr><td>Registrations</td><td className="num"><b>{fmt(s.projection.registrations)}</b></td><td className="num muted">goal {fmt(g.registered)}</td></tr>
              <tr><td>Confirmed</td><td className="num"><b>{fmt(s.projection.confirmed)}</b></td><td /></tr>
              <tr><td>Verified visitors</td><td className="num"><b>{fmt(s.projection.visitors)}</b></td><td className="num muted">goal {fmt(g.visitors)}</td></tr>
              <tr><td>Spend</td><td className="num"><b>{inr(s.projection.spend)}</b></td><td className="num muted">budget {inr(s.target?.budget)}</td></tr>
              {!post && <tr><td>Days to event</td><td className="num">{s.projection.daysToEvent}</td><td /></tr>}
              <tr><td>Reg. pace (14d)</td><td className="num">{fmt(s.projection.regPerDay, 1)}/day</td><td className="num muted">{s.projection.requiredRegPerDay !== null ? `need ${fmt(s.projection.requiredRegPerDay, 1)}/day` : ''}</td></tr>
            </tbody>
          </table>
          <p className="small muted">{s.projection.note}</p>
          <div className="row"><button className="btn sm" onClick={() => goto('plan')}>Open budget planner →</button></div>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><h2>Campaign health</h2><span className="sub">{post ? 'efficiency = cost per verified visitor' : 'efficiency = cost per confirmed registration'} vs blended</span><div className="spacer" /><button className="btn sm" onClick={() => goto('campaigns')}>Manage campaigns →</button></div>
        <div className="grid g4">
          {s.campaigns.filter((c: any) => c.campaign_id !== 'UNATTRIBUTED').map((c: any) => (
            <div key={c.campaign_id} className="insight" style={{ borderLeftColor: c.health.label === 'SCALE' ? 'var(--good)' : c.health.label === 'CUT' ? 'var(--bad)' : c.health.label === 'FIX' ? 'var(--warn)' : 'var(--info)' }}>
              <div className="row"><b>{c.campaign_name}</b><div className="spacer" /><Badge k={c.health.label === 'NO DATA' ? 'NODATA' : c.health.label}>{c.health.label}</Badge></div>
              <div className="small muted">{c.owner_name} · {c.status}</div>
              <div className="small" style={{ marginTop: 4 }}>{fmt(c.registered)} reg · {fmt(post ? c.visitors : c.confirmed)} {post ? 'visitors' : 'confirmed'} · {inr(c.spend)} · {inr(post ? c.costs.perVisitor : c.costs.perConfirmed)}/{post ? 'visitor' : 'conf.'}</div>
              {c.health.bottleneck && <div className="small warn">Bottleneck: {c.health.bottleneck}</div>}
            </div>
          ))}
        </div>
      </div>

      {taskDraft && <TaskModal initial={taskDraft} onClose={() => setTaskDraft(null)} />}
      {editAssumptions && <AssumptionsModal a={s.assumptions} onClose={() => setEditAssumptions(false)} />}
    </div>
  );
}

export function AskBtn({ q, label = 'Ask ✨' }: { q: string; label?: string }) {
  const { askCopilot } = useApp();
  return <button className="btn sm" onClick={() => askCopilot(q)}>{label}</button>;
}

function AssumptionsModal({ a, onClose }: { a: any; onClose: () => void }) {
  const { refresh, toast } = useApp();
  const [v, setV] = useState({ show_rate: a.show_rate * 100, walkin_estimate: a.walkin_estimate, spend_elasticity: a.spend_elasticity });
  const save = async () => {
    try {
      await api('/api/settings', { method: 'PATCH', body: { show_rate: Number(v.show_rate) / 100, walkin_estimate: Number(v.walkin_estimate), spend_elasticity: Number(v.spend_elasticity) } });
      toast('Assumptions saved — projections updated'); refresh(); onClose();
    } catch (e: any) { toast(e.message, true); }
  };
  return (
    <Modal title="Planning assumptions" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <p className="small muted">These are assumptions, not data. They drive pre-event projections and the budget planner, and are shown wherever used.</p>
      <div className="form-grid">
        <Field label="Show rate, confirmed → attended (%)"><input className="input" type="number" min={1} max={100} value={v.show_rate} onChange={(e) => setV({ ...v, show_rate: e.target.value as any })} /></Field>
        <Field label="Walk-ins (unregistered visitors)"><input className="input" type="number" min={0} value={v.walkin_estimate} onChange={(e) => setV({ ...v, walkin_estimate: e.target.value as any })} /></Field>
        <Field label="Spend elasticity (0 = linear, 0.5 = strong diminishing returns)" full><input className="input" type="number" step={0.05} min={0} max={0.9} value={v.spend_elasticity} onChange={(e) => setV({ ...v, spend_elasticity: e.target.value as any })} /></Field>
      </div>
    </Modal>
  );
}
