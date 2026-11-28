import { getDataset, upsertRows, nextId } from '@/lib/dataset';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

const EDITABLE = ['campaign_name', 'channel', 'target_audience', 'objective', 'owner_name', 'planned_start_at', 'planned_end_at', 'status', 'planned_budget_inr', 'notes'];
const STATUS = ['active', 'paused', 'stopped'];

export const POST = route(async (req: Request) => {
  const b = await req.json();
  if (!b.campaign_name) return fail('campaign_name is required');
  const ds = await getDataset();
  const id = nextId(ds.tables.campaigns, 'campaign_id', 'C', 2);
  const owner = ds.tables.campaigns.find((c) => c.owner_name === b.owner_name);
  const row: any = { campaign_id: id, owner_id: owner?.owner_id ?? null, created_at: new Date().toISOString(), status: 'active' };
  for (const k of EDITABLE) if (b[k] !== undefined && b[k] !== '') row[k] = k === 'planned_budget_inr' ? Number(b[k]) : b[k];
  await upsertRows('campaigns', [row], 'user', `Created campaign ${id} ${row.campaign_name}`);
  return ok(row, 201);
});

export const PATCH = route(async (req: Request) => {
  const { campaign_id, changes, actor } = await req.json();
  const ds = await getDataset();
  const cur = ds.tables.campaigns.find((c) => c.campaign_id === campaign_id);
  if (!cur) return fail(`Unknown campaign ${campaign_id}`, 404);
  if (changes?.status && !STATUS.includes(changes.status)) return fail('status must be active, paused or stopped');
  const next: any = { ...cur };
  for (const k of EDITABLE) {
    if (changes?.[k] === undefined) continue;
    next[k] = k === 'planned_budget_inr' ? (changes[k] === '' || changes[k] === null ? null : Number(changes[k])) : changes[k];
  }
  if (next.planned_budget_inr !== null && next.planned_budget_inr !== undefined && Number.isNaN(next.planned_budget_inr)) return fail('planned_budget_inr must be a number');
  if (changes?.owner_name) {
    const o = ds.tables.campaigns.find((c) => c.owner_name === changes.owner_name);
    if (o) next.owner_id = o.owner_id;
  }
  const diff = Object.keys(changes || {}).filter((k) => EDITABLE.includes(k)).map((k) => `${k}: ${cur[k] ?? '–'} → ${next[k] ?? '–'}`).join('; ');
  await upsertRows('campaigns', [next], actor || 'user', `Updated ${campaign_id}: ${diff}`);
  return ok(next);
});
