import { getDataset, getAssumptions, upsertRows } from '@/lib/dataset';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const GET = route(async () => ok(getAssumptions(await getDataset())));

export const PATCH = route(async (req: Request) => {
  const b = await req.json();
  const next = { ...getAssumptions(await getDataset()) };
  if (b.show_rate !== undefined) {
    const v = Number(b.show_rate);
    if (!(v > 0 && v <= 1)) return fail('show_rate must be between 0 and 1');
    next.show_rate = v;
  }
  if (b.walkin_estimate !== undefined) {
    const v = Number(b.walkin_estimate);
    if (!(v >= 0)) return fail('walkin_estimate must be ≥ 0');
    next.walkin_estimate = Math.round(v);
  }
  if (b.spend_elasticity !== undefined) {
    const v = Number(b.spend_elasticity);
    if (!(v >= 0 && v < 1)) return fail('spend_elasticity must be in [0, 1)');
    next.spend_elasticity = v;
  }
  await upsertRows('settings', [next], 'user', `Assumptions: show rate ${next.show_rate}, walk-ins ${next.walkin_estimate}, elasticity ${next.spend_elasticity}`);
  return ok(next);
});
