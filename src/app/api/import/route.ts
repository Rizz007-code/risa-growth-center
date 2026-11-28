import { importTables } from '@/lib/dataset';
import { parseWorkbook } from '@/lib/sheets';
import { ok, fail, route } from '@/lib/http';
export const dynamic = 'force-dynamic';

// Replace source tables from an uploaded workbook (original sheet names) or a single table CSV.
export const POST = route(async (req: Request) => {
  const form = await req.formData();
  const file = form.get('file') as File | null;
  if (!file) return fail('No file uploaded');
  const res = parseWorkbook(new Uint8Array(await file.arrayBuffer()), file.name);
  if (!Object.keys(res.tables).length) return fail(res.warnings.join(' ') || 'No tables recognised');
  await importTables(res.tables, res.duplicatesRemoved, `Imported ${file.name}`);
  return ok({
    imported: Object.fromEntries(Object.entries(res.tables).map(([k, v]) => [k, v.length])),
    duplicatesRemoved: res.duplicatesRemoved, conflictingDuplicates: res.conflictingDuplicates, warnings: res.warnings,
  });
});
