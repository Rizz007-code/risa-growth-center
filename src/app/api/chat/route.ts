import { getDataset } from '@/lib/dataset';
import { runAgent } from '@/lib/ai/agent';
import { ok, fail, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const b = await req.json();
  const messages = (b.messages || []).filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim());
  if (!messages.length || messages[messages.length - 1].role !== 'user') return fail('Last message must be from the user');
  const ds = await getDataset();
  return ok(await runAgent(ds, resolveAsOf(ds, b.asOf), messages));
});
