'use client';
import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { useApp, useFetch, api, fmt, inr, pctf, Badge, Field, Modal, Loading, STATUS_LABEL } from './ui';
import { TaskModal } from './Tasks';
import { AskBtn } from './Overview';

type SortKey = 'campaign_name' | 'spend' | 'identified' | 'registered' | 'confirmed' | 'visitors' | 'eff' | 'identToReg' | 'regToConfirmed' | 'showRate';

export default function Campaigns() {
  const { asOf, version } = useApp();
  const { data: s, error } = useFetch<any>(`/api/snapshot?asOf=${asOf}`, [version]);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'eff', dir: 1 });

  const post = s?.phase !== 'pre-event';
  const rows = useMemo(() => {
    if (!s) return [];
    const val = (c: any) => {
      if (sort.k === 'eff') return (post ? c.costs.perVisitor : c.costs.perConfirmed) ?? Infinity;
      if (['identToReg', 'regToConfirmed', 'showRate'].includes(sort.k)) return c.rates[sort.k] ?? -1;
      return c[sort.k];
    };
    return [...s.campaigns].sort((a, b) => (a.campaign_id === 'UNATTRIBUTED' ? 1 : b.campaign_id === 'UNATTRIBUTED' ? -1 : (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sort.dir));
  }, [s, sort, post]);

  if (error) return <div className="empty">{error}</div>;
  if (!s) return <Loading />;
  const A = s.attributed;
  const th = (k: SortKey, label: string, num = true) => (
    <th className={num ? 'num' : ''} style={{ cursor: 'pointer' }} onClick={() => setSort({ k, dir: sort.k === k ? (sort.dir === 1 ? -1 : 1) : k === 'eff' || k === 'campaign_name' ? 1 : -1 })}>
      {label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );
  const camp = open ? s.campaigns.find((c: any) => c.campaign_id === open) : null;

  return (
    <div className="grid">
      <div className="section-title"><h1>Campaigns</h1><p>Funnel, efficiency and health per campaign as of {asOf}. Click a row to manage it.</p><div className="spacer" /><button className="btn primary" onClick={() => setCreating(true)}>＋ New campaign</button></div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              {th('campaign_name', 'Campaign', false)}<th>Health</th><th>Status</th>
              {th('spend', 'Spend')}{th('identified', 'Identified')}{th('registered', 'Registered')}{th('confirmed', 'Confirmed')}{post && th('visitors', 'Visitors')}
              {th('identToReg', 'Ident→Reg')}{th('regToConfirmed', 'Reg→Conf')}{post && th('showRate', 'Show rate')}
              {th('eff', post ? '₹ / visitor' : '₹ / confirmed')}<th className="num">Last 7d reg (prev)</th><th>Bottleneck</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c: any) => (
              <tr key={c.campaign_id} className="click" onClick={() => c.campaign_id !== 'UNATTRIBUTED' && setOpen(c.campaign_id)}>
                <td><b>{c.campaign_name}</b><div className="small muted">{c.campaign_id} · {c.channel || '—'} · {c.owner_name || '—'}</div></td>
                <td><Badge k={c.health.label === 'NO DATA' ? 'NODATA' : c.health.label} title={c.health.reasons.join('\n')}>{c.health.label}</Badge></td>
                <td>{c.campaign_id !== 'UNATTRIBUTED' && <Badge k={c.status}>{c.status}</Badge>}</td>
                <td className="num">{inr(c.spend)}{c.planned_budget_inr ? <div className="small muted">of {inr(c.planned_budget_inr)}</div> : null}</td>
                <td className="num">{fmt(c.identified)}</td><td className="num">{fmt(c.registered)}</td><td className="num">{fmt(c.confirmed)}</td>{post && <td className="num"><b>{fmt(c.visitors)}</b></td>}
                <RateCell v={c.rates.identToReg} b={A.rates.identToReg} /><RateCell v={c.rates.regToConfirmed} b={A.rates.regToConfirmed} />{post && <RateCell v={c.rates.showRate} b={A.rates.showRate} />}
                <td className="num"><b>{c.campaign_id === 'UNATTRIBUTED' ? '—' : inr(post ? c.costs.perVisitor : c.costs.perConfirmed)}</b></td>
                <td className="num">{fmt(c.last7.registered)} <span className="muted">({fmt(c.prev7.registered)})</span></td>
                <td className="small">{c.health.bottleneck || '—'}</td>
              </tr>
            ))}
            <tr style={{ background: 'var(--panel-2)' }}>
              <td><b>Blended (attributed)</b></td><td /><td />
              <td className="num">{inr(A.spend)}</td><td className="num">{fmt(A.identified)}</td><td className="num">{fmt(A.registered)}</td><td className="num">{fmt(A.confirmed)}</td>{post && <td className="num">{fmt(A.visitors)}</td>}
              <td className="num">{pctf(A.rates.identToReg)}</td><td className="num">{pctf(A.rates.regToConfirmed)}</td>{post && <td className="num">{pctf(A.rates.showRate)}</td>}
              <td className="num"><b>{inr(post ? A.costs.perVisitor : A.costs.perConfirmed)}</b></td><td /><td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">Rates are coloured vs the blended rate (green ≥ +3 pts, red ≤ −5 pts). Health: SCALE ≤ 0.8× blended cost and no stage &gt;5 pts below blend · FIX ≥ 1.2× or a stage ≥ 8 pts below · CUT ≥ 1.6× blended cost. Hover a badge for the reasons.</p>
      {camp && <CampaignDrawer c={camp} snap={s} onClose={() => setOpen(null)} />}
      {creating && <NewCampaign onClose={() => setCreating(false)} />}
    </div>
  );
}

function RateCell({ v, b }: { v: number | null; b: number | null }) {
  const d = v !== null && b !== null ? v - b : 0;
  return <td className="num"><span className="heat" style={{ background: d >= 3 ? 'var(--good-soft)' : d <= -5 ? 'var(--bad-soft)' : 'transparent', color: d >= 3 ? 'var(--good)' : d <= -5 ? 'var(--bad)' : undefined }}>{pctf(v)}</span></td>;
}

function CampaignDrawer({ c, snap, onClose }: { c: any; snap: any; onClose: () => void }) {
  const { asOf, version, meta, refresh, toast } = useApp();
  const { data: ts } = useFetch<any>(`/api/series?asOf=${asOf}&campaignId=${c.campaign_id}`, [version]);
  const { data: tasks } = useFetch<any[]>('/api/tasks', [version]);
  const [form, setForm] = useState({ status: c.status, planned_budget_inr: c.planned_budget_inr ?? '', owner_name: c.owner_name || '', notes: c.notes || '' });
  const [daily, setDaily] = useState({ activity_date: asOf, marketing_spend_inr: '', impressions: '', clicks: '', reported_reach: '', landing_page_sessions: '', registration_starts: '' });
  const [taskDraft, setTaskDraft] = useState<any>(null);
  const post = snap.phase !== 'pre-event';

  const save = async () => {
    try {
      await api('/api/campaigns', { method: 'PATCH', body: { campaign_id: c.campaign_id, changes: form } });
      toast(`${c.campaign_name} saved`); refresh();
    } catch (e: any) { toast(e.message, true); }
  };
  const logDaily = async () => {
    try {
      const body: any = { campaign_id: c.campaign_id, activity_date: daily.activity_date };
      for (const [k, v] of Object.entries(daily)) if (k !== 'activity_date' && v !== '') body[k] = Number(v);
      const r = await api('/api/daily', { body });
      toast(`Saved ${r.activity_id} — analytics updated`); refresh();
    } catch (e: any) { toast(e.message, true); }
  };
  const chart = (ts?.series || []).map((d: any) => ({ date: d.date.slice(5), Registrations: d.newRegistrations, Identified: d.newIdentified, 'Spend ₹': d.spend }));
  const ctasks = (tasks || []).filter((t) => t.campaign_id === c.campaign_id);
  const metricsRows: [string, any, any][] = [
    ['Spend', inr(c.spend), c.planned_budget_inr ? `${pctf(c.budgetUsedPct)} of planned ${inr(c.planned_budget_inr)}` : 'no planned budget set'],
    ['Impressions / clicks', `${fmt(c.impressions)} / ${fmt(c.clicks)}`, `CTR ${pctf(c.rates.ctr)} (anonymous events)`],
    ['Identified', fmt(c.identified), `${inr(c.costs.perIdentified)} each · ${pctf(c.rates.identPer100Clicks)} per click`],
    ['Engaged (high intent)', fmt(c.engaged), `${pctf(c.rates.engagedShare)} of identified · ${fmt(c.optOuts)} opted out (${pctf(c.rates.optOutRate)})`],
    ['Registered', fmt(c.registered), `${pctf(c.rates.identToReg)} of identified (blend ${pctf(snap.attributed.rates.identToReg)}) · ${inr(c.costs.perRegistration)} each`],
    ['Confirmed', fmt(c.confirmed), `${pctf(c.rates.regToConfirmed)} of registered (blend ${pctf(snap.attributed.rates.regToConfirmed)}) · ${fmt(c.cancelled)} cancelled · ${fmt(c.waitlisted)} waitlisted`],
  ];
  if (post) metricsRows.push(['Verified visitors', fmt(c.visitors), `show rate ${pctf(c.rates.showRate)} (blend ${pctf(snap.attributed.rates.showRate)}) · ${inr(c.costs.perVisitor)} per visitor`]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer">
        <div className="row"><h2 style={{ fontSize: 18 }}>{c.campaign_name}</h2><Badge k={c.health.label === 'NO DATA' ? 'NODATA' : c.health.label}>{c.health.label}</Badge><div className="spacer" />
          <AskBtn q={`Diagnose ${c.campaign_name} (${c.campaign_id}) as of ${asOf}: what is the bottleneck, and should we scale, change or stop it?`} label="Diagnose with ✨" />
          <button className="btn sm" onClick={onClose}>✕</button></div>
        <p className="small muted">{c.campaign_id} · {c.channel} · {c.target_audience}<br />Objective: {c.objective}</p>
        <div className="grid">
          <div className="card">
            <div className="card-h"><h3>Why this label</h3></div>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{c.health.reasons.map((r: string) => <li key={r}>{r}</li>)}{c.health.bottleneck && <li><b>Bottleneck:</b> {c.health.bottleneck}</li>}</ul>
          </div>
          <div className="card">
            <div className="card-h"><h3>Funnel & unit economics</h3><span className="sub">as of {asOf}</span></div>
            <table className="t"><tbody>{metricsRows.map(([k, v, d]) => <tr key={k}><td>{k}</td><td className="num"><b>{v}</b></td><td className="small muted">{d}</td></tr>)}</tbody></table>
          </div>
          <div className="card">
            <div className="card-h"><h3>Daily trend</h3></div>
            <div style={{ height: 220 }}>
              <ResponsiveContainer>
                <ComposedChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--muted)' }} minTickGap={20} />
                  <YAxis yAxisId="l" tick={{ fontSize: 10, fill: 'var(--muted)' }} width={34} />
                  <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 10, fill: 'var(--muted)' }} width={46} tickFormatter={(v) => fmt(v)} />
                  <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar isAnimationActive={false} yAxisId="r" dataKey="Spend ₹" fill="#cbd5e1" />
                  <Line isAnimationActive={false} yAxisId="l" dataKey="Identified" stroke="#0ea5e9" dot={false} />
                  <Line isAnimationActive={false} yAxisId="l" dataKey="Registrations" stroke="#4f46e5" dot={false} strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Manage campaign</h3><span className="sub">changes are saved and logged</span></div>
            <div className="form-grid">
              <Field label="Status"><select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{['active', 'paused', 'stopped'].map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Planned budget (₹)"><input className="input" type="number" value={form.planned_budget_inr} onChange={(e) => setForm({ ...form, planned_budget_inr: e.target.value })} /></Field>
              <Field label="Owner"><input className="input" list="owners2" value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /><datalist id="owners2">{meta.owners.map((o: string) => <option key={o} value={o} />)}</datalist></Field>
              <Field label="Notes" full><textarea className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            </div>
            <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}><button className="btn primary" onClick={save}>Save campaign</button></div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Log / edit daily activity</h3><span className="sub">same date overwrites that day's record; negative spend = vendor credit</span></div>
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
              <Field label="Date"><input className="input" type="date" value={daily.activity_date} onChange={(e) => setDaily({ ...daily, activity_date: e.target.value })} /></Field>
              <Field label="Spend ₹"><input className="input" type="number" value={daily.marketing_spend_inr} onChange={(e) => setDaily({ ...daily, marketing_spend_inr: e.target.value })} /></Field>
              <Field label="Impressions"><input className="input" type="number" value={daily.impressions} onChange={(e) => setDaily({ ...daily, impressions: e.target.value })} /></Field>
              <Field label="Clicks"><input className="input" type="number" value={daily.clicks} onChange={(e) => setDaily({ ...daily, clicks: e.target.value })} /></Field>
              <Field label="Reach"><input className="input" type="number" value={daily.reported_reach} onChange={(e) => setDaily({ ...daily, reported_reach: e.target.value })} /></Field>
              <Field label="Landing sessions"><input className="input" type="number" value={daily.landing_page_sessions} onChange={(e) => setDaily({ ...daily, landing_page_sessions: e.target.value })} /></Field>
              <Field label="Form starts"><input className="input" type="number" value={daily.registration_starts} onChange={(e) => setDaily({ ...daily, registration_starts: e.target.value })} /></Field>
              <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={logDaily}>Save day</button></div>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Tasks for this campaign</h3><div className="spacer" /><button className="btn sm" onClick={() => setTaskDraft({ campaign_id: c.campaign_id, owner_name: c.owner_name })}>＋ Task</button></div>
            {ctasks.length ? (
              <table className="t"><tbody>{ctasks.map((t) => <tr key={t.task_id} className="click" onClick={() => setTaskDraft(t)}><td className="mono">{t.task_id}</td><td>{t.title}</td><td>{t.owner_name}</td><td>{t.due_date}</td><td><Badge k={t.status}>{STATUS_LABEL[t.status]}</Badge></td></tr>)}</tbody></table>
            ) : <div className="small muted">No tasks yet.</div>}
          </div>
        </div>
        {taskDraft && <TaskModal initial={taskDraft} onClose={() => setTaskDraft(null)} />}
      </div>
    </div>
  );
}

function NewCampaign({ onClose }: { onClose: () => void }) {
  const { meta, refresh, toast } = useApp();
  const [f, setF] = useState<any>({ campaign_name: '', channel: '', target_audience: '', objective: '', owner_name: '', planned_budget_inr: '', planned_start_at: '', planned_end_at: '' });
  const save = async () => {
    try {
      const body = { ...f, planned_start_at: f.planned_start_at ? `${f.planned_start_at}T09:00:00+05:30` : null, planned_end_at: f.planned_end_at ? `${f.planned_end_at}T20:00:00+05:30` : null };
      const r = await api('/api/campaigns', { body });
      toast(`Created ${r.campaign_id}`); refresh(); onClose();
    } catch (e: any) { toast(e.message, true); }
  };
  const inp = (k: string, label: string, type = 'text', full = false) => <Field label={label} full={full}><input className="input" type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} list={k === 'owner_name' ? 'owners3' : undefined} /></Field>;
  return (
    <Modal title="New campaign" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Create</button></>}>
      <div className="form-grid">
        {inp('campaign_name', 'Name', 'text', true)}{inp('channel', 'Channel (e.g. referrals, whatsapp)')}{inp('owner_name', 'Owner')}
        {inp('target_audience', 'Target audience', 'text', true)}{inp('objective', 'Objective', 'text', true)}
        {inp('planned_budget_inr', 'Planned budget ₹', 'number')}<div />{inp('planned_start_at', 'Planned start', 'date')}{inp('planned_end_at', 'Planned end', 'date')}
        <datalist id="owners3">{meta.owners.map((o: string) => <option key={o} value={o} />)}</datalist>
      </div>
    </Modal>
  );
}
