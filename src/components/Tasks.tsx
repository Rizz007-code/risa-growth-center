'use client';
import React, { useMemo, useState } from 'react';
import { useApp, useFetch, api, Badge, Modal, Field, Loading, STATUS_LABEL } from './ui';

const STATUSES = ['todo', 'in_progress', 'blocked', 'done'];

export function TaskModal({ initial, onClose }: { initial: any; onClose: () => void }) {
  const { meta, refresh, toast } = useApp();
  const editing = !!initial.task_id;
  const [t, setT] = useState<any>({ status: 'todo', priority: 'medium', ...initial });
  const set = (k: string, v: any) => setT((x: any) => ({ ...x, [k]: v }));
  const save = async () => {
    try {
      if (!t.title?.trim()) throw new Error('Title is required');
      if (editing) {
        const { task_id, created_at, updated_at, ...changes } = t;
        await api('/api/tasks', { method: 'PATCH', body: { task_id, changes } });
        toast(`Saved ${task_id}`);
      } else {
        const r = await api('/api/tasks', { body: t });
        toast(`Created ${r.task_id}`);
      }
      refresh(); onClose();
    } catch (e: any) { toast(e.message, true); }
  };
  const del = async () => {
    if (!confirm(`Delete ${t.task_id}?`)) return;
    try { await api(`/api/tasks?id=${t.task_id}`, { method: 'DELETE' }); toast(`Deleted ${t.task_id}`); refresh(); onClose(); } catch (e: any) { toast(e.message, true); }
  };
  return (
    <Modal title={editing ? `Edit ${t.task_id}` : 'New task'} onClose={onClose} footer={<>{editing && <button className="btn danger" onClick={del}>Delete</button>}<div className="spacer" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{editing ? 'Save' : 'Create task'}</button></>}>
      <div className="form-grid">
        <Field label="Title" full><input className="input" value={t.title || ''} onChange={(e) => set('title', e.target.value)} autoFocus /></Field>
        <Field label="Description" full><textarea className="input" value={t.description || ''} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="Campaign">
          <select className="input" value={t.campaign_id || ''} onChange={(e) => {
            const c = meta.campaigns.find((x: any) => x.campaign_id === e.target.value);
            setT((x: any) => ({ ...x, campaign_id: e.target.value || null, owner_name: x.owner_name || c?.owner_name || null }));
          }}>
            <option value="">— none / cross-campaign —</option>
            {meta.campaigns.map((c: any) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} · {c.campaign_name}</option>)}
          </select>
        </Field>
        <Field label="Owner">
          <input className="input" list="owners" value={t.owner_name || ''} onChange={(e) => set('owner_name', e.target.value)} />
          <datalist id="owners">{meta.owners.map((o: string) => <option key={o} value={o} />)}</datalist>
        </Field>
        <Field label="Due date"><input className="input" type="date" value={t.due_date || ''} onChange={(e) => set('due_date', e.target.value)} /></Field>
        <Field label="Priority"><select className="input" value={t.priority} onChange={(e) => set('priority', e.target.value)}>{['high', 'medium', 'low'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Status"><select className="input" value={t.status} onChange={(e) => set('status', e.target.value)}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
        {t.source && <Field label="Source"><input className="input" value={t.source} disabled /></Field>}
      </div>
    </Modal>
  );
}

export default function Tasks() {
  const { asOf, version, meta, refresh, toast } = useApp();
  const { data: tasks, error } = useFetch<any[]>('/api/tasks', [version]);
  const [edit, setEdit] = useState<any>(null);
  const [view, setView] = useState<'board' | 'list'>('board');
  const [f, setF] = useState({ owner: '', campaign: '', q: '', overdue: false });

  const rows = useMemo(() => (tasks || []).map((t) => ({ ...t, overdue: !!t.due_date && t.status !== 'done' && t.due_date < asOf }))
    .filter((t) => (!f.owner || t.owner_name === f.owner) && (!f.campaign || (f.campaign === '—' ? !t.campaign_id : t.campaign_id === f.campaign)) && (!f.overdue || t.overdue) && (!f.q || JSON.stringify(t).toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))), [tasks, f, asOf]);

  if (error) return <div className="empty">{error}</div>;
  if (!tasks) return <Loading />;
  const move = async (t: any, status: string) => {
    try { await api('/api/tasks', { method: 'PATCH', body: { task_id: t.task_id, changes: { status } } }); refresh(); } catch (e: any) { toast(e.message, true); }
  };
  const cname = (id: string) => meta.campaigns.find((c: any) => c.campaign_id === id)?.campaign_name || id;
  const counts = { open: rows.filter((t) => t.status !== 'done').length, overdue: rows.filter((t) => t.overdue).length, ai: rows.filter((t) => t.source === 'ai_copilot').length };

  return (
    <div className="grid">
      <div className="section-title"><h1>Tasks & action items</h1><p>{counts.open} open · <span className={counts.overdue ? 'bad' : ''}>{counts.overdue} overdue (vs snapshot {asOf})</span> · {counts.ai} created via copilot</p></div>
      <div className="row">
        <input className="input" style={{ width: 220 }} placeholder="Search tasks…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select className="input" style={{ width: 180 }} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value="">All owners</option>{meta.owners.map((o: string) => <option key={o}>{o}</option>)}</select>
        <select className="input" style={{ width: 220 }} value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })}><option value="">All campaigns</option><option value="—">Cross-campaign</option>{meta.campaigns.map((c: any) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}</select>
        <label className="row small"><input type="checkbox" checked={f.overdue} onChange={(e) => setF({ ...f, overdue: e.target.checked })} /> Overdue only</label>
        <div className="spacer" />
        <button className={`btn sm ${view === 'board' ? 'primary' : ''}`} onClick={() => setView('board')}>Board</button>
        <button className={`btn sm ${view === 'list' ? 'primary' : ''}`} onClick={() => setView('list')}>List</button>
        <button className="btn primary" onClick={() => setEdit({})}>＋ New task</button>
      </div>
      {view === 'board' ? (
        <div className="kanban">
          {STATUSES.map((s) => (
            <div key={s} className="kcol">
              <div className="row"><b>{STATUS_LABEL[s]}</b><span className="muted small">{rows.filter((t) => t.status === s).length}</span></div>
              {rows.filter((t) => t.status === s).map((t) => (
                <div key={t.task_id} className={`kcard ${t.overdue ? 'overdue' : ''}`} onClick={() => setEdit(t)}>
                  <div className="row" style={{ gap: 4 }}><span className="mono muted">{t.task_id}</span><Badge k={t.priority} />{t.source === 'ai_copilot' && <Badge k="ai">AI</Badge>}{t.overdue && <Badge k="overdue">overdue</Badge>}</div>
                  <div style={{ fontWeight: 600, margin: '4px 0' }}>{t.title}</div>
                  <div className="small muted">{t.owner_name || 'Unassigned'} · {t.due_date || 'no date'}{t.campaign_id ? ` · ${cname(t.campaign_id)}` : ''}</div>
                  <div className="row" style={{ marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
                    {STATUSES.filter((x) => x !== s).map((x) => <button key={x} className="btn sm" onClick={() => move(t, x)}>→ {STATUS_LABEL[x]}</button>)}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>ID</th><th>Title</th><th>Campaign</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th><th>Source</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.task_id} className="click" onClick={() => setEdit(t)}>
                  <td className="mono">{t.task_id}</td><td>{t.title}{t.overdue && <> <Badge k="overdue">overdue</Badge></>}</td><td>{t.campaign_id ? cname(t.campaign_id) : '—'}</td>
                  <td>{t.owner_name || '—'}</td><td>{t.due_date || '—'}</td><td><Badge k={t.priority} /></td><td><Badge k={t.status}>{STATUS_LABEL[t.status]}</Badge></td><td className="small muted">{t.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <div className="empty">No tasks match.</div>}
        </div>
      )}
      {edit && <TaskModal initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
