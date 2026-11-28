'use client';
import React, { createContext, useContext, useEffect, useState } from 'react';

export const fmt = (n: any, d = 0) => (n === null || n === undefined || Number.isNaN(n) ? '–' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
export const inr = (n: any) => (n === null || n === undefined ? '–' : `₹${fmt(n)}`);
export const pctf = (n: any) => (n === null || n === undefined ? '–' : `${fmt(n, 1)}%`);
export const STATUS_LABEL: Record<string, string> = { todo: 'To do', in_progress: 'In progress', blocked: 'Blocked', done: 'Done' };

export async function api<T = any>(url: string, opts?: { method?: string; body?: any; form?: FormData }): Promise<T> {
  const res = await fetch(url, {
    method: opts?.method || (opts?.body || opts?.form ? 'POST' : 'GET'),
    headers: opts?.body ? { 'content-type': 'application/json' } : undefined,
    body: opts?.form ? opts.form : opts?.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

/* App-wide context: as-of date, data version (bumps after every mutation), meta, toasts, copilot bridge */
export interface AppCtx {
  asOf: string; setAsOf: (d: string) => void;
  version: number; refresh: () => void;
  meta: any;
  toast: (msg: string, err?: boolean) => void;
  askCopilot: (q: string) => void;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

export function useFetch<T = any>(url: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!url) return;
    let live = true;
    setLoading(true);
    api<T>(url).then((d) => { if (live) { setData(d); setError(null); } }).catch((e) => live && setError(e.message)).finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);
  return { data, error, loading, setData };
}

export function Badge({ k, children, title }: { k: string; children?: React.ReactNode; title?: string }) {
  return <span className={`badge b-${String(k).replace(/\s/g, '')}`} title={title}>{children ?? k}</span>;
}

export function Kpi({ label, value, foot, progress, hint }: { label: string; value: React.ReactNode; foot?: React.ReactNode; progress?: number | null; hint?: string }) {
  const p = progress ?? null;
  return (
    <div className="card kpi" title={hint}>
      <div className="label"><span>{label}</span>{p !== null && <span>{fmt(p, 1)}%</span>}</div>
      <div className="value">{value}</div>
      {p !== null && <div className={`bar ${p >= 100 ? 'good' : p >= 85 ? 'warn' : 'bad'}`}><div style={{ width: `${Math.min(100, p)}%` }} /></div>}
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="row" style={{ marginBottom: 12 }}><h2>{title}</h2><div className="spacer" /><button className="btn sm" onClick={onClose}>✕</button></div>
        {children}
        {footer && <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return <label className={`field ${full ? 'full' : ''}`}><span>{label}</span>{children}</label>;
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <div className="empty"><span className="dots">{what}</span></div>;
}

/* Tiny, dependency-free markdown renderer for copilot replies (bold, italics, code, lists, tables, headings). */
function inline(s: string) {
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
}
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = cells(l);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*[-*•]\s+/.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*[-*•]\s+/, ''))}</li>`);
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))}</li>`);
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h4>${inline(h[2])}</h4>`); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !/^\s*\|.*\|\s*$/.test(lines[i])) para.push(inline(lines[i++]));
    out.push(`<p>${para.join('<br/>')}</p>`);
  }
  return <div className="md" dangerouslySetInnerHTML={{ __html: out.join('') }} />;
}

export const CHART_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#64748b', '#ec4899', '#14b8a6'];
