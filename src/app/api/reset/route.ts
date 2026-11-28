import { resetToOriginal } from '@/lib/dataset';
import { ok, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  await resetToOriginal(!!b.includeTasks);
  return ok({ reset: true });
});
