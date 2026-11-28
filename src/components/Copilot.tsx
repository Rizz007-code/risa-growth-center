'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useApp, api, Markdown } from './ui';

interface Msg { role: 'user' | 'assistant' | 'note'; content: string; trace?: any[]; pending?: any[]; model?: string | null; done?: Record<string, string> }

const SUGGESTIONS = [
  'How are we tracking against our goals, and what is the projection?',
  'Which campaign has the worst cost per visitor and why?',
  'Where is the biggest bottleneck in the funnel?',
  'If we move ₹30,000 from Paid Social to College Partnerships, what happens?',
  'Compare registrations in the last two weeks by campaign',
  'What do we know about attendees’ colleges or age groups?',
  'Create a task to fix the weakest campaign',
];

export default function Copilot({ onClose, pendingQ, qNonce }: { onClose: () => void; pendingQ: React.MutableRefObject<string | null>; qNonce: number }) {
  const { asOf, refresh, toast, meta } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);

  useEffect(() => {
    try { const s = localStorage.getItem('gc-chat'); if (s) setMsgs(JSON.parse(s)); } catch {}
    loaded.current = true;
  }, []);
  useEffect(() => {
    if (loaded.current) try { localStorage.setItem('gc-chat', JSON.stringify(msgs.slice(-40))); } catch {}
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs]);
  useEffect(() => {
    if (pendingQ.current) { const q = pendingQ.current; pendingQ.current = null; send(q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qNonce]);

  const history = (list: Msg[]) => list.filter((m) => m.role !== 'note' || m.content.startsWith('[Action confirmed]'))
    .map((m) => ({ role: m.role === 'note' ? 'user' : m.role, content: m.content }))
    // merge consecutive same-role turns (Gemini prefers alternation)
    .reduce((acc: any[], m) => { if (acc.length && acc[acc.length - 1].role === m.role) acc[acc.length - 1].content += `\n\n${m.content}`; else acc.push({ ...m }); return acc; }, []);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next = [...msgs, { role: 'user' as const, content: q }];
    setMsgs(next); setInput(''); setBusy(true);
    try {
      const r = await api('/api/chat', { body: { asOf, messages: history(next) } });
      setMsgs((m) => [...m, { role: 'assistant', content: r.reply, trace: r.trace, pending: r.pending, model: r.model }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'assistant', content: `⚠️ ${e.message}` }]);
    } finally { setBusy(false); }
  }

  async function confirmAction(mi: number, a: any) {
    try {
      const r = await api('/api/actions', { body: { type: a.type, payload: a.payload } });
      setMsgs((m) => m.map((x, i) => (i === mi ? { ...x, done: { ...(x.done || {}), [a.id]: 'confirmed' } } : x)).concat({ role: 'note', content: `[Action confirmed] ${r.message}` }));
      toast(r.message); refresh();
    } catch (e: any) { toast(e.message, true); }
  }
  function dismiss(mi: number, a: any) {
    setMsgs((m) => m.map((x, i) => (i === mi ? { ...x, done: { ...(x.done || {}), [a.id]: 'dismissed' } } : x)));
  }

  return (
    <aside className="copilot">
      <div className="copilot-h">
        <div><b>✨ Growth Copilot</b><div className="small muted">Grounded in live data · snapshot {asOf}</div></div>
        <div className="spacer" />
        <button className="btn sm" onClick={() => setMsgs([])} title="Clear conversation">Clear</button>
        <button className="btn sm" onClick={onClose}>✕</button>
      </div>
      <div className="copilot-body" ref={bodyRef}>
        {!meta.aiConfigured && <div className="banner">GEMINI_API_KEY is not set on the server, so the copilot can’t answer yet. Dashboards still work.</div>}
        {!msgs.length && (
          <>
            <div className="small muted">Ask about performance, bottlenecks, budgets or tasks. Answers come from tool calls on the current data (expand “evidence” under each answer). The copilot can propose tasks or campaign changes; nothing is written until you click Confirm.</div>
            <div className="chips">{SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
          </>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === 'assistant' ? <Markdown text={m.content} /> : m.role === 'note' ? `✅ ${m.content.replace('[Action confirmed] ', '')}` : m.content}
            {m.pending?.map((a) => (
              <div key={a.id} className="action-card" style={{ marginTop: 8 }}>
                <div><b>Proposed action</b> · {a.summary}</div>
                {a.payload?.description && <div className="small muted" style={{ marginTop: 2 }}>{a.payload.description}</div>}
                {a.payload?.reason && <div className="small muted" style={{ marginTop: 2 }}>Reason: {a.payload.reason}</div>}
                <div className="row" style={{ marginTop: 6 }}>
                  {m.done?.[a.id] ? <span className="small">{m.done[a.id] === 'confirmed' ? '✅ Confirmed' : 'Dismissed'}</span> : <>
                    <button className="btn sm primary" onClick={() => confirmAction(i, a)}>Confirm</button>
                    <button className="btn sm" onClick={() => dismiss(i, a)}>Dismiss</button>
                  </>}
                </div>
              </div>
            ))}
            {!!m.trace?.length && (
              <details className="trace">
                <summary>evidence: {m.trace.length} tool call{m.trace.length > 1 ? 's' : ''} ({[...new Set(m.trace.map((t) => t.name))].join(', ')}){m.model ? ` · ${m.model}` : ''}</summary>
                {m.trace.map((t, j) => <div key={j}><b>{t.name}</b> <span className="mono">{JSON.stringify(t.args)}</span><pre>{t.preview}</pre></div>)}
              </details>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant"><span className="dots">Analysing live data</span></div>}
      </div>
      <form className="copilot-f" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea className="input" placeholder="Ask a question… (Enter to send)" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <button className="btn primary" disabled={busy || !input.trim()}>Send</button>
      </form>
    </aside>
  );
}
