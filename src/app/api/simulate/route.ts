import { getDataset } from '@/lib/dataset';
import { snapshot, simulate, optimise } from '@/lib/analytics';
import { ok, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request) => {
  const body = await req.json();
  const ds = await getDataset();
  const s = snapshot(ds, resolveAsOf(ds, body.asOf));
  const e = body.elasticity === undefined ? undefined : Math.min(0.9, Math.max(0, Number(body.elasticity)));
  return ok(body.optimise ? optimise(s, body.totalBudget ? Number(body.totalBudget) : undefined, e) : simulate(s, body.allocation || {}, e));
});
