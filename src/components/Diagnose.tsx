'use client';
import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, ReferenceLine } from 'recharts';
import { useApp, useFetch, fmt, inr, pctf, Loading } from './ui';
import { AskBtn } from './Overview';

export default function Diagnose() {
  const { asOf, version } = useApp();
  const { data: s } = useFetch<any>(`/api/snapshot?asOf=${asOf}`, [version]);
  const { data: d } = useFetch<any>(`/api/diagnostics?asOf=${asOf}`, [version]);
  if (!s || !d) return <Loading />;
  const post = s.phase !== 'pre-event';
  const camps = s.campaigns.filter((c: any) => c.campaign_id !== 'UNATTRIBUTED');
  const A = s.attributed;
  const stages: [string, string, number][] = [['identToReg', 'Identified → Registered', 1], ['regToConfirmed', 'Registered → Confirmed', 1], ...(post ? [['showRate', 'Confirmed → Attended', 1] as [string, string, number]] : []), ['engagedShare', 'High-intent share', 1], ['optOutRate', 'Opt-out rate', -1]];
  const eff = camps.map((c: any) => ({ name: c.campaign_name, value: post ? c.costs.perVisitor : c.costs.perConfirmed, label: c.health.label })).filter((x: any) => x.value !== null).sort((a: any, b: any) => a.value - b.value);
  const blendedEff = post ? A.costs.perVisitor : A.costs.perConfirmed;
  const drivers = camps.map((c: any) => ({ name: c.campaign_name, last: c.last7.registered, prev: c.prev7.registered, delta: c.last7.registered - c.prev7.registered, spendLast: c.last7.spend, spendPrev: c.prev7.spend }))
    .sort((a: any, b: any) => Math.abs(b.delta) - Math.abs(a.delta));
  const totalDelta = drivers.reduce((a: number, x: any) => a + x.delta, 0);
  const dq = s.dataQuality;

  return (
    <div className="grid">
      <div className="section-title"><h1>Diagnose</h1><p>Where is the funnel leaking, what is driving change, and which signals predict attendance?</p><div className="spacer" /><AskBtn q={`What is the single biggest bottleneck in our funnel as of ${asOf}, and what is driving it?`} label="Ask copilot ✨" /></div>

      <div className="grid g2">
        <div className="card">
          <div className="card-h"><h2>Stage conversion by campaign</h2><span className="sub">cell = rate; colour = gap vs blended</span></div>
          <div className="table-wrap" style={{ border: 0 }}>
            <table className="t">
              <thead><tr><th>Campaign</th>{stages.map(([, l]) => <th key={l} className="num">{l}</th>)}</tr></thead>
              <tbody>
                {camps.map((c: any) => (
                  <tr key={c.campaign_id}><td>{c.campaign_name}</td>
                    {stages.map(([k, l, dir]) => {
                      const v = c.rates[k], b = A.rates[k];
                      const gap = v !== null && b !== null ? (v - b) * dir : 0;
                      const bg = gap >= 3 ? `rgba(16,185,129,${Math.min(0.45, gap / 30)})` : gap <= -3 ? `rgba(239,68,68,${Math.min(0.5, -gap / 30)})` : 'transparent';
                      return <td key={l} className="num"><span className="heat" style={{ background: bg }}>{pctf(v)}</span></td>;
                    })}
                  </tr>
                ))}
                <tr style={{ background: 'var(--panel-2)' }}><td><b>Blended</b></td>{stages.map(([k, l]) => <td key={l} className="num"><b>{pctf(A.rates[k])}</b></td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>{post ? 'Cost per verified visitor' : 'Cost per confirmed registration'}</h2><span className="sub">dashed = blended {inr(blendedEff)}</span></div>
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={eff} layout="vertical" margin={{ left: 30, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--muted)' }} tickFormatter={(v) => `₹${v}`} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                <Tooltip formatter={(v: any) => inr(v)} contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 12 }} />
                <ReferenceLine x={blendedEff} stroke="#ef4444" strokeDasharray="4 4" />
                <Bar isAnimationActive={false} dataKey="value" name="₹">{eff.map((e: any) => <Cell key={e.name} fill={e.label === 'SCALE' ? '#10b981' : e.label === 'CUT' ? '#ef4444' : e.label === 'FIX' ? '#f59e0b' : '#6366f1'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="card-h"><h2>What drove the last 7 days</h2><span className="sub">registrations {addDaysLabel(asOf, -6)}–{asOf.slice(5)} vs prior 7 days · net {totalDelta >= 0 ? '+' : ''}{totalDelta}</span></div>
          <table className="t">
            <thead><tr><th>Campaign</th><th className="num">Last 7d</th><th className="num">Prior 7d</th><th className="num">Δ</th><th className="num">Spend last / prior</th></tr></thead>
            <tbody>{drivers.map((x: any) => <tr key={x.name}><td>{x.name}</td><td className="num">{x.last}</td><td className="num">{x.prev}</td><td className={`num ${x.delta > 0 ? 'good' : x.delta < 0 ? 'bad' : ''}`}>{x.delta > 0 ? '+' : ''}{x.delta}</td><td className="num">{inr(x.spendLast)} / {inr(x.spendPrev)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="card">
          <div className="card-h"><h2>Leading indicators of attendance</h2><span className="sub">{d.caveat}</span></div>
          <table className="t">
            <thead><tr><th>Signal among confirmed registrants</th><th className="num">With</th><th className="num">Show rate with</th><th className="num">without</th></tr></thead>
            <tbody>{d.leadingIndicators.map((x: any) => <tr key={x.signal}><td>{x.signal}</td><td className="num">{fmt(x.confirmedWith)}</td><td className="num"><b>{pctf(x.showRateWith)}</b></td><td className="num">{pctf(x.showRateWithout)}</td></tr>)}</tbody>
          </table>
          <table className="t" style={{ marginTop: 10 }}>
            <thead><tr><th>Registered … before event</th><th className="num">Confirmed</th><th className="num">Show rate</th></tr></thead>
            <tbody>{d.leadTime.map((x: any) => <tr key={x.leadTime}><td>{x.leadTime}</td><td className="num">{fmt(x.confirmed)}</td><td className="num">{pctf(x.showRate)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>

      <div className="grid g3">
        <div className="card">
          <div className="card-h"><h2>Recoverable demand</h2><span className="sub">identified but not registered</span></div>
          <table className="t">
            <thead><tr><th>Campaign</th><th className="num">Not registered</th><th className="num">Abandoned form</th><th className="num">Opted out</th></tr></thead>
            <tbody>{d.recoverableLeads.map((x: any) => <tr key={x.campaign}><td>{x.campaign}</td><td className="num">{fmt(x.identifiedNotRegistered)}</td><td className="num"><b>{fmt(x.abandonedForm)}</b></td><td className="num">{fmt(x.optedOut)}</td></tr>)}</tbody>
          </table>
          <p className="small muted">Pipeline at risk: {fmt(d.pipelineAtRisk.waitlisted)} waitlisted · {fmt(d.pipelineAtRisk.cancelled)} cancelled · {fmt(d.pipelineAtRisk.interested)} still “interested”.</p>
        </div>
        <div className="card">
          <div className="card-h"><h2>Gate load</h2><span className="sub">admission attempts per hour (capacity planning)</span></div>
          {d.peakHours.length ? <table className="t"><tbody>{d.peakHours.map((x: any) => <tr key={x.hour}><td>{x.hour}</td><td className="num"><b>{fmt(x.admissions)}</b></td></tr>)}</tbody></table> : <div className="small muted">No check-ins yet at this snapshot.</div>}
        </div>
        <div className="card">
          <div className="card-h"><h2>Data quality & definitions</h2></div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Duplicate import rows removed: {Object.entries(dq.duplicatesRemoved || {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}</li>
            <li>Non-external people excluded: {Object.entries(dq.nonExternalPeople).map(([k, v]) => `${k} ${v}`).join(', ')}</li>
            <li>Check-ins not counted: {dq.checkins.denied} denied, {dq.checkins.pending} pending, {dq.checkins.nonExternalAdmits} non-external admits; {dq.checkins.repeatAdmissionsSamePerson} repeat admissions counted once</li>
            <li>Vendor credits: {dq.spendCredits.rows} rows, {inr(dq.spendCredits.totalInr)}</li>
            <li>Walk-in identities: {dq.walkInPeople} (no campaign, visible as “Unattributed”)</li>
            {dq.notes.map((n: string) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

function addDaysLabel(d: string, n: number) {
  const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(5, 10);
}
