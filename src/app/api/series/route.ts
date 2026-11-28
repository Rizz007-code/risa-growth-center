import { getDataset } from '@/lib/dataset';
import { timeSeries } from '@/lib/analytics';
import { ok, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const ds = await getDataset();
  const sp = new URL(req.url).searchParams;
  const asOf = resolveAsOf(ds, sp.get('asOf'));
  return ok({ asOf, campaignId: sp.get('campaignId'), series: timeSeries(ds, asOf, sp.get('campaignId')) });
});
