'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ctx, api } from './ui';
import Overview from './Overview';
import Campaigns from './Campaigns';
import Diagnose from './Diagnose';
import Planner from './Planner';
import Tasks from './Tasks';
import DataManager from './DataManager';
import Copilot from './Copilot';

const TABS = [
  ['overview', 'Overview'],
  ['campaigns', 'Campaigns'],
  ['diagnose', 'Diagnose'],
  ['plan', 'Decide & Plan'],
  ['tasks', 'Tasks'],
  ['data', 'Data'],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [asOf, setAsOfState] = useState<string>('');
  const [version, setVersion] = useState(0);
  const [meta, setMeta] = useState<any>(null);
  const [toastMsg, setToast] = useState<{ m: string; err?: boolean } | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const pendingQ = useRef<string | null>(null);
  const [qNonce, setQNonce] = useState(0);

  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('tab');
      const t = (fromUrl || localStorage.getItem('gc-tab')) as Tab | null; if (t && TABS.some(([k]) => k === t)) setTab(t);
      if (localStorage.getItem('gc-copilot') === '1') setCopilotOpen(true);
    } catch {}
  }, []);
  useEffect(() => { try { localStorage.setItem('gc-tab', tab); } catch {} }, [tab]);
  useEffect(() => { try { localStorage.setItem('gc-copilot', copilotOpen ? '1' : '0'); } catch {} }, [copilotOpen]);

  useEffect(() => {
    api('/api/meta').then((m) => {
      setMeta(m);
      setAsOfState((cur) => {
        if (cur) return cur;
        let saved: string | null = null;
        try { saved = localStorage.getItem('gc-asof'); } catch {}
        return saved && saved >= m.historyStart && saved <= m.historyEnd ? saved : m.historyEnd;
      });
    }).catch((e) => setToast({ m: e.message, err: true }));
  }, [version]);

  const setAsOf = (d: string) => { setAsOfState(d); try { localStorage.setItem('gc-asof', d); } catch {} };
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((m: string, err?: boolean) => { setToast({ m, err }); setTimeout(() => setToast(null), 3500); }, []);
  const askCopilot = useCallback((q: string) => { pendingQ.current = q; setCopilotOpen(true); setQNonce((n) => n + 1); }, []);

  if (!meta || !asOf) return <div className="empty" style={{ paddingTop: 120 }}><span className="dots">Loading Growth Center</span></div>;

  const shift = (days: number) => {
    const d = new Date(`${asOf}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days);
    const s = d.toISOString().slice(0, 10);
    if (s >= meta.historyStart && s <= meta.historyEnd) setAsOf(s);
  };

  return (
    <Ctx.Provider value={{ asOf, setAsOf, version, refresh, meta, toast, askCopilot }}>
      <div className="app">
        <header className="topbar">
          <div className="brand"><b>🎪 Festival Growth Center</b><span>{meta.event?.event_name} · Attendee growth</span></div>
          <nav className="tabs">
            {TABS.map(([k, label]) => <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{label}</button>)}
          </nav>
          <div className="spacer" />
          <div className="asof" title="Every metric is computed as of the end of this day (IST). No later records leak into earlier snapshots.">
            <span>Snapshot as of</span>
            <button className="btn sm" onClick={() => shift(-7)} title="Back 7 days">−7d</button>
            <input type="date" value={asOf} min={meta.historyStart} max={meta.historyEnd} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
            <button className="btn sm" onClick={() => shift(7)} title="Forward 7 days">+7d</button>
            <button className="btn sm" onClick={() => setAsOf(meta.historyEnd)}>Latest</button>
          </div>
          <button className={`btn ${copilotOpen ? '' : 'primary'}`} onClick={() => setCopilotOpen((o) => !o)}>✨ Copilot</button>
        </header>
        <main className={`main ${copilotOpen ? 'with-copilot' : ''}`}>
          {!meta.source?.persistent && <div className="banner">Demo storage: no DATABASE_URL configured on this deployment, so edits are kept only while this server instance lives. Configure Postgres for durable persistence (see README).</div>}
          {tab === 'overview' && <Overview goto={setTab as any} />}
          {tab === 'campaigns' && <Campaigns />}
          {tab === 'diagnose' && <Diagnose />}
          {tab === 'plan' && <Planner />}
          {tab === 'tasks' && <Tasks />}
          {tab === 'data' && <DataManager />}
        </main>
        {copilotOpen && <Copilot onClose={() => setCopilotOpen(false)} pendingQ={pendingQ} qNonce={qNonce} />}
        {toastMsg && <div className={`toast ${toastMsg.err ? 'err' : ''}`}>{toastMsg.m}</div>}
      </div>
    </Ctx.Provider>
  );
}
