import { NextResponse } from 'next/server';
import type { Dataset } from './dataset';

export function ok(data: any, status = 200) {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}
export function fail(e: any, status = 400) {
  return NextResponse.json({ error: e?.message || String(e) }, { status });
}
export function route<T extends any[]>(fn: (...a: T) => Promise<Response>) {
  return async (...a: T) => {
    try { return await fn(...a); } catch (e: any) { console.error(e); return fail(e, 500); }
  };
}
export const isDate = (s: any) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export function resolveAsOf(ds: Dataset, v: string | null | undefined) {
  const end = String(ds.tables.event[0]?.history_end || '2025-04-20').slice(0, 10);
  return isDate(v) ? (v as string) : end;
}
