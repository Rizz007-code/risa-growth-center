import { getDataset } from '@/lib/dataset';
import { diagnostics } from '@/lib/analytics';
import { ok, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const ds = await getDataset();
  return ok(diagnostics(ds, resolveAsOf(ds, new URL(req.url).searchParams.get('asOf'))));
});
