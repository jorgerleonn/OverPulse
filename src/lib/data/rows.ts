import type { ActivityRecord, ActivityStreamRecord } from "@/lib/analytics/types";

export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return new Date(String(value)).toISOString();
}

export function toIsoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

/**
 * `pg` devuelve `Date` para columnas timestamptz; la app espera ISO strings
 * (contratos de UI y comparaciones con `Date.parse`). Normaliza esas columnas.
 */
export function normalizeActivityRow(row: Record<string, unknown>): ActivityRecord {
  return {
    ...row,
    started_at: toIso(row.started_at),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  } as unknown as ActivityRecord;
}

export function normalizeStreamRow(row: Record<string, unknown>): ActivityStreamRecord {
  return {
    ...row,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  } as unknown as ActivityStreamRecord;
}
