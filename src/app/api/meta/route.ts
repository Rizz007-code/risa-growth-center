import { getDataset } from '@/lib/dataset';
import { ok, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const ds = await getDataset();
  const ev = ds.tables.event[0] || {};
  const owners = [...new Set([...ds.tables.campaigns.map((c) => c.owner_name), ...ds.tables.people.map((p) => p.owner_name), ...ds.tables.tasks.map((t) => t.owner_name)].filter(Boolean))].sort();
  return ok({
    event: ev,
    historyStart: String(ev.history_start || '').slice(0, 10),
    historyEnd: String(ev.history_end || '').slice(0, 10),
    campaigns: ds.tables.campaigns
      .map((c) => ({ campaign_id: c.campaign_id, campaign_name: c.campaign_name, owner_name: c.owner_name, channel: c.channel, status: c.status || 'active' }))
      .sort((a, b) => a.campaign_id.localeCompare(b.campaign_id)),
    owners,
    version: ds.version,
    source: ds.meta,
    aiConfigured: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    counts: Object.fromEntries(Object.entries(ds.tables).map(([k, v]) => [k, v.length])),
  });
});
