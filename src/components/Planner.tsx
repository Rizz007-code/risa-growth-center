'use client';
import React, { useEffect, useState } from 'react';
import { useApp, useFetch, api, fmt, inr, Badge, Loading } from './ui';
import { TaskModal } from './Tasks';
import { AskBtn } from './Overview';

export default function Planner() {
  const { asOf, version, refresh, toast } = useApp();
  const { data: s } = useFetch<any>(`/api/snapshot?asOf=${asOf}`, [version]);
  const [alloc, setAlloc] = useState<Record<string, number>>({});
  const [elasticity, setElasticity] = useState<number | null>(null);
  const [sim, setSim] = useState<any>(null);
  const [taskDraft, setTaskDraft] = useState<any>(null);

  const camps = (s?.campaigns || []).filter((c: any) => c.campaign_id !== 'UNATTRIBUTED' && c.spend > 0);
  useEffect(() => {
    if (!s) return;
    setAlloc(Object.fromEntries(camps.map((c: any) => [c.campaign_id, c.spend])));
    setElasticity(s.assumptions.spend_elasticity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.asOf, s?.dataSource?.version]);
  useEffect(() => {
    if (!s || elasticity === null || !Object.keys(alloc).length) return;
    const h = setTimeout(() => api('/api/simulate', { body: { asOf, allocation: alloc, elasticity } }).then(setSim).catch((e) => toast(e.message, true)), 200);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alloc, elasticity, asOf]);

  if (!s || elasticity === null) return <Loading />;
  const post = s.phase !== 'pre-event';
  const total = Object.values(alloc).reduce((a, b) => a + b, 0);
  const base = camps.reduce((a: number, c: any) => a + c.spend, 0);
  const optimiseNow = async () => {
    try {
      const r = await api('/api/simulate', { body: { asOf, optimise: true, totalBudget: total, elasticity } });
      setAlloc(Object.fromEntries(r.rows.map((x: any) => [x.campaign_id, x.newSpend])));
      toast('Optimal split loaded (greedy, each campaign bounded 50–200% of current)');
    } catch (e: any) { toast(e.message, true); }
  };
  const applyBudgets = async () => {
    if (!confirm('Write these amounts as each campaign’s planned budget?')) return;
    try {
      for (const c of camps) await api('/api/campaigns', { method: 'PATCH', body: { campaign_id: c.campaign_id, changes: { planned_budget_inr: alloc[c.campaign_id] } } });
      toast('Planned budgets saved to campaigns'); refresh();
    } catch (e: any) { toast(e.message, true); }
  };
  const decisions = s.campaigns.filter((c: any) => c.campaign_id !== 'UNATTRIBUTED' && c.health.label !== 'NO DATA');
  const verb: Record<string, string> = { SCALE: 'Scale', MAINTAIN: 'Maintain', FIX: 'Change', CUT: 'Stop / restructure' };

  return (
    <div className="grid">
      <div className="section-title"><h1>Decide & plan</h1><p>Scale / change / stop calls and a what-if budget planner, both computed from live data as of {asOf}.</p><div className="spacer" /><AskBtn q={`Given performance as of ${asOf}, how should we reallocate budget? Use simulate_budget and explain the trade-offs and risks.`} label="Ask copilot for a plan ✨" /></div>

      <div className="card">
        <div className="card-h"><h2>Scale / change / stop</h2><span className="sub">thresholds: SCALE ≤0.8× blended cost · FIX ≥1.2× or stage ≥8 pts below · CUT ≥1.6×</span></div>
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="t">
            <thead><tr><th>Campaign</th><th>Call</th><th>Evidence</th><th className="num">{post ? '₹/visitor' : '₹/confirmed'}</th><th /></tr></thead>
            <tbody>
              {decisions.sort((a: any, b: any) => (a.health.efficiencyRatio ?? 9) - (b.health.efficiencyRatio ?? 9)).map((c: any) => (
                <tr key={c.campaign_id}>
                  <td><b>{c.campaign_name}</b><div className="small muted">{c.owner_name}</div></td>
                  <td><Badge k={c.health.label}>{verb[c.health.label] || c.health.label}</Badge></td>
                  <td className="small">{c.health.reasons.join(' · ')}{c.health.bottleneck ? ` · bottleneck: ${c.health.bottleneck}` : ''}</td>
                  <td className="num">{inr(post ? c.costs.perVisitor : c.costs.perConfirmed)}</td>
                  <td className="right"><button className="btn sm" onClick={() => setTaskDraft({
                    title: `${verb[c.health.label]}: ${c.campaign_name}`, campaign_id: c.campaign_id, owner_name: c.owner_name, priority: c.health.label === 'CUT' || c.health.label === 'FIX' ? 'high' : 'medium',
                    description: `Planner call (${asOf}): ${c.health.reasons.join('; ')}`,
                  })}>＋ Task</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <h2>Budget reallocation simulator</h2>
          <span className="sub">outcome = {sim?.outcomeMetric}</span>
          <div className="spacer" />
          <label className="row small">Elasticity <input className="input" style={{ width: 80 }} type="number" step={0.05} min={0} max={0.9} value={elasticity} onChange={(e) => setElasticity(Number(e.target.value))} /></label>
          <button className="btn sm" onClick={() => setAlloc(Object.fromEntries(camps.map((c: any) => [c.campaign_id, c.spend])))}>Reset</button>
          <button className="btn sm" onClick={optimiseNow}>Optimise same total</button>
          <button className="btn sm primary" onClick={applyBudgets}>Save as planned budgets</button>
        </div>
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="t">
            <thead><tr><th>Campaign</th><th className="num">Current spend</th><th style={{ width: '32%' }}>New spend</th><th className="num">Outcome now</th><th className="num">Outcome new</th><th className="num">Δ</th><th className="num">₹/outcome new</th></tr></thead>
            <tbody>
              {camps.map((c: any) => {
                const r = sim?.rows.find((x: any) => x.campaign_id === c.campaign_id);
                return (
                  <tr key={c.campaign_id}>
                    <td>{c.campaign_name} <Badge k={c.health.label}>{c.health.label}</Badge></td>
                    <td className="num">{inr(c.spend)}</td>
                    <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                      <input type="range" min={0} max={Math.max(c.spend * 3, 10000)} step={1000} value={alloc[c.campaign_id] ?? c.spend} onChange={(e) => setAlloc({ ...alloc, [c.campaign_id]: Number(e.target.value) })} style={{ flex: 1 }} />
                      <input className="input" style={{ width: 96 }} type="number" step={1000} value={alloc[c.campaign_id] ?? c.spend} onChange={(e) => setAlloc({ ...alloc, [c.campaign_id]: Number(e.target.value) })} />
                    </div></td>
                    <td className="num">{fmt(r?.baseOutcome)}</td><td className="num"><b>{fmt(r?.outcome)}</b></td>
                    <td className={`num ${r?.delta > 0 ? 'good' : r?.delta < 0 ? 'bad' : ''}`}>{r?.delta > 0 ? '+' : ''}{fmt(r?.delta)}</td>
                    <td className="num">{inr(r?.cpaNew)}</td>
                  </tr>
                );
              })}
              <tr style={{ background: 'var(--panel-2)' }}>
                <td><b>Total</b></td><td className="num">{inr(base)}</td><td className={total > base ? 'warn' : ''}><b>{inr(total)}</b> {total !== base && <span className="small">({total > base ? '+' : ''}{inr(total - base)} vs current)</span>}</td>
                <td className="num">{fmt(sim?.totals.baseOutcome)}</td><td className="num"><b>{fmt(sim?.totals.outcome)}</b></td>
                <td className={`num ${sim?.totals.delta > 0 ? 'good' : sim?.totals.delta < 0 ? 'bad' : ''}`}><b>{sim?.totals.delta > 0 ? '+' : ''}{fmt(sim?.totals.delta)}</b></td><td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="small muted">{sim?.method} Approved budget: {inr(s.target?.budget)}. Campaigns with no spend yet can’t be modelled.</p>
      </div>
      {taskDraft && <TaskModal initial={taskDraft} onClose={() => setTaskDraft(null)} />}
    </div>
  );
}
