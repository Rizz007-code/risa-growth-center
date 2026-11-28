import { getDataset, upsertRows } from '@/lib/dataset';
import { ok, fail, route, isDate } from '@/lib/http';
export const dynamic = 'force-dynamic';

const NUM = ['impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr'];

// Log or edit one day of campaign activity (upsert by activity_id).
export const POST = route(async (req: Request) => {
  const b = await req.json();
  const ds = await getDataset();
  const camp = ds.tables.campaigns.find((c) => c.campaign_id === b.campaign_id);
  if (!camp) return fail('Unknown campaign');
  if (!isDate(b.activity_date)) return fail('activity_date must be YYYY-MM-DD');
  const id = b.activity_id || `AD-${camp.campaign_id}-${b.activity_date.slice(5).replace('-', '')}`;
  const existing = ds.tables.campaign_daily.find((d) => d.activity_id === id);
  const row: any = {
    ...(existing || {}), campaign_name: camp.campaign_name, owner_name: camp.owner_name, activity_date: b.activity_date,
    platform: b.platform || existing?.platform || 'manual entry', activity_id: id, campaign_id: camp.campaign_id, owner_id: camp.owner_id,
  };
  for (const k of NUM) {
    const v = b[k] ?? existing?.[k] ?? 0;
    if (Number.isNaN(Number(v))) return fail(`${k} must be a number`);
    row[k] = Math.round(Number(v));
  }
  await upsertRows('campaign_daily', [row], 'user', `${existing ? 'Edited' : 'Logged'} daily activity ${id} (spend ₹${row.marketing_spend_inr})`);
  return ok(row);
});
