'use client';
import React, { useState } from 'react';
import { useApp, useFetch, api, fmt, Modal, Field, Loading } from './ui';

const TABLES = ['campaigns', 'campaign_daily', 'targets', 'people', 'lead_interactions', 'registrations', 'registration_history', 'checkins', 'event', 'tasks', 'settings', 'activity_log'];

export default function DataManager() {
  const { version, meta, refresh, toast } = useApp();
  const [table, setTable] = useState('campaign_daily');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const { data } = useFetch<any>(`/api/records?table=${table}&q=${encodeURIComponent(q)}&page=${page}&pageSize=50`, [version]);

  const upload = async (file: File) => {
    const fd = new FormData(); fd.append('file', file);
    setBusy(true);
    try {
      const r = await api('/api/import', { form: fd });
      toast(`Imported ${Object.entries(r.imported).map(([k, v]) => `${k}: ${v}`).join(', ')}${Object.keys(r.duplicatesRemoved).length ? ` · duplicates removed ${JSON.stringify(r.duplicatesRemoved)}` : ''}`);
      refresh();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  const reset = async () => {
    const includeTasks = confirm('Reset source data to the original assignment dataset.\n\nOK = also reset tasks to the seed set\nCancel = keep current tasks');
    setBusy(true);
    try { await api('/api/reset', { body: { includeTasks } }); toast('Source data reset to original'); refresh(); } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  const del = async (row: any) => {
    if (!confirm(`Delete ${row[data.idField]} from ${table}?`)) return;
    try { await api(`/api/records?table=${table}&id=${encodeURIComponent(row[data.idField])}`, { method: 'DELETE' }); toast('Deleted — analytics updated'); refresh(); } catch (e: any) { toast(e.message, true); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="grid">
      <div className="section-title"><h1>Data</h1><p>Browse and edit any source record; every change re-computes all analytics and copilot answers. Source: <b>{meta.source?.sourceLabel}</b> · storage: {meta.source?.storage}{meta.source?.persistent ? ' (persistent)' : ' (ephemeral)'}</p></div>
      <div className="card">
        <div className="row">
          <label className="btn primary" style={{ cursor: busy ? 'wait' : 'pointer' }}>⬆ Import workbook / CSV
            <input type="file" accept=".xlsx,.xls,.csv" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
          <button className="btn" onClick={reset} disabled={busy}>↺ Reset to original dataset</button>
          <a className="btn" href="/CampusFest_Attendee_Growth.xlsx" download>⬇ Original workbook</a>
          <span className="small muted">Import accepts the original Google-Sheet export (same sheet names) or a single table CSV named like <code>campaign_daily.csv</code>. Imported tables replace current ones; duplicate IDs are removed.</span>
        </div>
      </div>
      <div className="row">
        <select className="input" style={{ width: 220 }} value={table} onChange={(e) => { setTable(e.target.value); setPage(1); }}>
          {TABLES.map((t) => <option key={t} value={t}>{t} ({fmt(meta.counts?.[t] ?? 0)})</option>)}
        </select>
        <input className="input" style={{ width: 260 }} placeholder="Search any field…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <div className="spacer" />
        {data?.editable && <button className="btn" onClick={() => setEdit({ __new: true, ...Object.fromEntries(data.columns.map((c: string) => [c, ''])) })}>＋ Add record</button>}
        <span className="small muted">{data ? `${fmt(data.total)} rows · page ${page}/${pages}` : ''}</span>
        <button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        <button className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
      </div>
      {!data ? <Loading /> : (
        <div className="table-wrap" style={{ maxHeight: '62vh' }}>
          <table className="t">
            <thead><tr>{data.editable && <th />}{data.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {data.rows.map((r: any) => (
                <tr key={r[data.idField]}>
                  {data.editable && <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={() => setEdit(r)}>Edit</button> <button className="btn sm danger" onClick={() => del(r)}>✕</button></td>}
                  {data.columns.map((c: string) => <td key={c} className={typeof r[c] === 'number' ? 'num' : 'small'} style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r[c] === null || r[c] === undefined ? <span className="muted">∅</span> : typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {!data.rows.length && <div className="empty">No rows.</div>}
        </div>
      )}
      {edit && <RecordModal table={table} idField={data?.idField} row={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function RecordModal({ table, idField, row, onClose }: { table: string; idField: string; row: any; onClose: () => void }) {
  const { refresh, toast } = useApp();
  const isNew = !!row.__new;
  const [r, setR] = useState<any>(() => { const { __new, ...x } = row; return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)])); });
  const [newField, setNewField] = useState('');
  const save = async () => {
    try {
      const out: any = {};
      for (const [k, v] of Object.entries(r)) {
        const s = String(v);
        out[k] = s === '' ? null : /^-?\d+(\.\d+)?$/.test(s) && !/_id$|^id$/.test(k) && !k.endsWith('_name') ? Number(s) : s === 'true' ? true : s === 'false' ? false : s;
      }
      await api('/api/records', { method: 'PUT', body: { table, row: out } });
      toast(`Saved ${out[idField]} — analytics updated`); refresh(); onClose();
    } catch (e: any) { toast(e.message, true); }
  };
  return (
    <Modal title={`${isNew ? 'Add' : 'Edit'} ${table} record`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <p className="small muted">Dates: ISO text in IST, e.g. <code>2025-04-12T10:00:00+05:30</code> or <code>2025-04-12</code> for daily rows. Key field <b>{idField}</b>{isNew ? ' must be unique' : ' (changing it creates a new record)'}.</p>
      <div className="form-grid">
        {Object.keys(r).map((k) => <Field key={k} label={k + (k === idField ? ' (key)' : '')}><input className="input" value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })} /></Field>)}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <input className="input" style={{ width: 200 }} placeholder="add field…" value={newField} onChange={(e) => setNewField(e.target.value)} />
        <button className="btn sm" onClick={() => { if (newField) { setR({ ...r, [newField]: '' }); setNewField(''); } }}>Add field</button>
      </div>
    </Modal>
  );
}
