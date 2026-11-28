import { getDataset } from '@/lib/dataset';
import { snapshot } from '@/lib/analytics';
import { ok, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const ds = await getDataset();
  const asOf = resolveAsOf(ds, new URL(req.url).searchParams.get('asOf'));
  return ok(snapshot(ds, asOf));
});
