import { getDataset, upsertRows, nextId } from '@/lib/dataset';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

// Executes a copilot-proposed action only after the user clicked Confirm in the chat.
export const POST = route(async (req: Request) => {
  const { type, payload } = await req.json();
  const ds = await getDataset();
  const now = new Date().toISOString();
  const actor = 'copilot (confirmed by user)';

  if (type === 'create_task') {
    if (!payload?.title) return fail('title required');
    const row = {
      task_id: nextId(ds.tables.tasks, 'task_id', 'TK-'), title: payload.title, description: payload.description || '',
      campaign_id: payload.campaign_id || null, owner_name: payload.owner_name || null, due_date: payload.due_date || null,
      priority: payload.priority || 'medium', status: 'todo', source: 'ai_copilot', created_at: now, updated_at: now,
    };
    await upsertRows('tasks', [row], actor, `Created ${row.task_id}: ${row.title}`);
    return ok({ message: `Task ${row.task_id} created: “${row.title}”`, record: row });
  }

  if (type === 'update_campaign') {
    const cur = ds.tables.campaigns.find((c) => c.campaign_id === payload?.campaign_id);
    if (!cur) return fail('Unknown campaign');
    const ch = payload.changes || {};
    const next: any = { ...cur };
    if (ch.status) next.status = ch.status;
    if (ch.planned_budget_inr !== undefined) next.planned_budget_inr = Number(ch.planned_budget_inr);
    if (ch.owner_name) next.owner_name = ch.owner_name;
    if (ch.notes) next.notes = [cur.notes, `${now.slice(0, 10)}: ${ch.notes}`].filter(Boolean).join('\n');
    const desc = Object.entries(ch).map(([k, v]) => `${k} → ${v}`).join(', ');
    await upsertRows('campaigns', [next], actor, `Updated ${cur.campaign_id}: ${desc}${payload.reason ? ` (reason: ${payload.reason})` : ''}`);
    return ok({ message: `Campaign ${cur.campaign_name} updated: ${desc}`, record: next });
  }

  if (type === 'update_task') {
    const cur = ds.tables.tasks.find((t) => t.task_id === payload?.task_id);
    if (!cur) return fail('Unknown task');
    const next = { ...cur, ...payload.changes, updated_at: now };
    const desc = Object.entries(payload.changes || {}).map(([k, v]) => `${k} → ${v}`).join(', ');
    await upsertRows('tasks', [next], actor, `Updated ${cur.task_id}: ${desc}`);
    return ok({ message: `Task ${cur.task_id} updated: ${desc}`, record: next });
  }

  return fail('Unknown action type');
});
