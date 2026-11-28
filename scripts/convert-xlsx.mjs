// Converts the original source workbook into data/original.json (the immutable seed / "reset" dataset).
// Usage: node scripts/convert-xlsx.mjs <input.xlsx> <output.json>
import fs from 'node:fs';
import { parseWorkbook } from '../src/lib/sheets.ts';

const [, , input, output] = process.argv;
const buf = fs.readFileSync(input);
const res = parseWorkbook(new Uint8Array(buf), input);
const out = {
  source: 'CampusFest 2025 – Attendee Growth Dataset (RISA Labs Growth APM assignment, synthetic)',
  converted_at: new Date().toISOString(),
  duplicatesRemoved: res.duplicatesRemoved,
  conflictingDuplicates: res.conflictingDuplicates,
  fieldGuide: res.fieldGuide,
  readme: res.readme,
  tables: res.tables,
};
fs.writeFileSync(output, JSON.stringify(out));
for (const [k, v] of Object.entries(res.tables)) console.log(k.padEnd(22), v.length);
console.log('duplicates removed', res.duplicatesRemoved, 'conflicts', res.conflictingDuplicates);
