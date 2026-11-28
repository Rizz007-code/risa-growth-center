import { getDataset } from '@/lib/dataset';
import { executeTool, toolDeclarations } from '@/lib/ai/tools';
import { ok, fail, route, resolveAsOf } from '@/lib/http';
export const dynamic = 'force-dynamic';

// Transparency/testing endpoint: lists the copilot's tools and runs one directly (same code path the LLM uses).
// propose_* tools only return a pending action here; nothing is written.
export const GET = route(async () => ok(toolDeclarations.map((t) => ({ name: t.name, description: t.description }))));
export const POST = route(async (req: Request) => {
  const { name, args, asOf } = await req.json();
  if (!toolDeclarations.some((t) => t.name === name)) return fail(`Unknown tool ${name}`);
  const ds = await getDataset();
  const ctx = { ds, asOf: resolveAsOf(ds, asOf), pending: [] as any[] };
  return ok({ result: await executeTool(name, args || {}, ctx), pending: ctx.pending });
});
