import { getDataset, upsertRows, deleteRows, nextId } from '@/lib/dataset';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

const FIELDS = ['title', 'description', 'campaign_id', 'owner_name', 'due_date', 'status', 'priority', 'source', 'linked_insight'];
const STATUS = ['todo', 'in_progress', 'blocked', 'done'];

export const GET = route(async () => ok((await getDataset()).tables.tasks));

export const POST = route(async (req: Request) => {
  const b = await req.json();
  if (!b.title) return fail('title is required');
  if (b.status && !STATUS.includes(b.status)) return fail('invalid status');
  const ds = await getDataset();
  const now = new Date().toISOString();
  const row: any = { task_id: nextId(ds.tables.tasks, 'task_id', 'TK-'), status: 'todo', priority: 'medium', source: 'manual', created_at: now, updated_at: now };
  for (const k of FIELDS) if (b[k] !== undefined && b[k] !== '') row[k] = b[k];
  await upsertRows('tasks', [row], 'user', `Created ${row.task_id}: ${row.title}`);
  return ok(row, 201);
});

export const PATCH = route(async (req: Request) => {
  const { task_id, changes } = await req.json();
  const ds = await getDataset();
  const cur = ds.tables.tasks.find((t) => t.task_id === task_id);
  if (!cur) return fail(`Unknown task ${task_id}`, 404);
  if (changes?.status && !STATUS.includes(changes.status)) return fail('invalid status');
  const next: any = { ...cur, updated_at: new Date().toISOString() };
  for (const k of FIELDS) if (changes?.[k] !== undefined) next[k] = changes[k] === '' ? null : changes[k];
  await upsertRows('tasks', [next], 'user', `Updated ${task_id}: ${Object.keys(changes || {}).map((k) => `${k} → ${changes[k]}`).join(', ')}`);
  return ok(next);
});

export const DELETE = route(async (req: Request) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return fail('id required');
  await deleteRows('tasks', [id], 'user', `Deleted task ${id}`);
  return ok({ deleted: id });
});
