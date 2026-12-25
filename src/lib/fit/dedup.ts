import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedActivityPayload } from "@/lib/fit/types";

export interface ExistingActivityLite {
  id: string;
  file_hash: string | null;
  external_id: string | null;
  started_at: string;
  distance_m: number;
  name?: string | null;
}

export interface ExistingIndex {
  byHash: Map<string, ExistingActivityLite>;
  byExternal: Map<string, ExistingActivityLite>;
  bySignature: Map<string, ExistingActivityLite>;
}

export type DuplicateReason =
  | "file_hash"
  | "external_id"
  | "same_time_distance"
  | "batch_duplicate";

export interface DuplicateInfo {
  reason: DuplicateReason;
  /** ID en BD de la actividad existente (si el duplicado ya estaba guardado). */
  existingId?: string;
  /** rowId de la fila previa del mismo lote. */
  existingRowId?: string;
}

export const DUPLICATE_REASON_LABELS: Record<DuplicateReason, string> = {
  file_hash: "Mismo archivo (SHA-256)",
  external_id: "Mismo ID de Strava",
  same_time_distance: "Mismo inicio y distancia",
  batch_duplicate: "Repetida en este lote",
};

export function emptyExistingIndex(): ExistingIndex {
  return { byHash: new Map(), byExternal: new Map(), bySignature: new Map() };
}

/**
 * Firma de deduplicación: inicio (al segundo) + distancia redondeada al metro,
 * equivalente al índice único `(user_id, started_at, distance_rounded)`.
 */
export function signatureFor(startedAtIso: string, distanceM: number): string {
  const parsed = Date.parse(startedAtIso);
  const seconds = Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
  return `${seconds}|${Math.round(distanceM)}`;
}

export function addExistingActivities(
  index: ExistingIndex,
  rows: ExistingActivityLite[],
): void {
  for (const row of rows) {
    if (!row || typeof row.id !== "string") continue;
    if (row.file_hash) index.byHash.set(row.file_hash, row);
    if (row.external_id) index.byExternal.set(row.external_id, row);
    if (row.started_at) {
      index.bySignature.set(signatureFor(row.started_at, Number(row.distance_m) || 0), row);
    }
  }
}

/**
 * Marca duplicados contra la BD y dentro del propio lote. Prioridad:
 * hash SHA-256 → external_id → firma inicio+distancia → duplicado del lote.
 * Las filas sin entrada en el mapa resultante son nuevas.
 */
export function classifyImportedBatch(
  results: ParsedActivityPayload[],
  existing: ExistingIndex,
): Map<string, DuplicateInfo> {
  const duplicates = new Map<string, DuplicateInfo>();
  const seenHash = new Map<string, string>();
  const seenExternal = new Map<string, string>();
  const seenSignature = new Map<string, string>();

  for (const row of results) {
    const existingByHash = existing.byHash.get(row.fileHash);
    if (existingByHash) {
      duplicates.set(row.rowId, { reason: "file_hash", existingId: existingByHash.id });
      continue;
    }

    if (row.externalId) {
      const existingByExternal = existing.byExternal.get(row.externalId);
      if (existingByExternal) {
        duplicates.set(row.rowId, {
          reason: "external_id",
          existingId: existingByExternal.id,
        });
        continue;
      }
    }

    const signature = signatureFor(row.startedAt, row.summary.distanceM);
    const existingBySignature = existing.bySignature.get(signature);
    if (existingBySignature) {
      duplicates.set(row.rowId, {
        reason: "same_time_distance",
        existingId: existingBySignature.id,
      });
      continue;
    }

    if (seenHash.has(row.fileHash)) {
      duplicates.set(row.rowId, {
        reason: "batch_duplicate",
        existingRowId: seenHash.get(row.fileHash),
      });
      continue;
    }
    if (row.externalId && seenExternal.has(row.externalId)) {
      duplicates.set(row.rowId, {
        reason: "batch_duplicate",
        existingRowId: seenExternal.get(row.externalId),
      });
      continue;
    }
    if (seenSignature.has(signature)) {
      duplicates.set(row.rowId, {
        reason: "batch_duplicate",
        existingRowId: seenSignature.get(signature),
      });
      continue;
    }

    seenHash.set(row.fileHash, row.rowId);
    if (row.externalId) seenExternal.set(row.externalId, row.rowId);
    seenSignature.set(signature, row.rowId);
  }

  return duplicates;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

const LITE_COLUMNS = "id, file_hash, external_id, started_at, distance_m, name";

/**
 * Carga los candidatos existentes del usuario para deduplicar la vista
 * previa (RLS: solo filas propias). Tres consultas acotadas: hashes, IDs
 * externos y ventana temporal de inicio.
 */
export async function loadExistingIndex(
  supabase: SupabaseClient,
  payloads: ParsedActivityPayload[],
): Promise<ExistingIndex> {
  const index = emptyExistingIndex();
  if (payloads.length === 0) return index;

  const hashes = Array.from(new Set(payloads.map((row) => row.fileHash).filter(Boolean)));
  const externalIds = Array.from(
    new Set(payloads.map((row) => row.externalId).filter((id): id is string => Boolean(id))),
  );
  const times = payloads.map((row) => row.startedAtMs).filter((ms) => Number.isFinite(ms));
  const minTime = times.length > 0 ? Math.min(...times) : Date.now();
  const maxTime = times.length > 0 ? Math.max(...times) : Date.now();

  for (const part of chunk(hashes, 80)) {
    const { data, error } = await supabase
      .from("activities")
      .select(LITE_COLUMNS)
      .in("file_hash", part);
    if (error) throw new Error(error.message);
    addExistingActivities(index, (data ?? []) as unknown as ExistingActivityLite[]);
  }

  for (const part of chunk(externalIds, 80)) {
    const { data, error } = await supabase
      .from("activities")
      .select(LITE_COLUMNS)
      .in("external_id", part);
    if (error) throw new Error(error.message);
    addExistingActivities(index, (data ?? []) as unknown as ExistingActivityLite[]);
  }

  if (times.length > 0) {
    const { data, error } = await supabase
      .from("activities")
      .select(LITE_COLUMNS)
      .gte("started_at", new Date(minTime - 2000).toISOString())
      .lte("started_at", new Date(maxTime + 2000).toISOString())
      .limit(5000);
    if (error) throw new Error(error.message);
    addExistingActivities(index, (data ?? []) as unknown as ExistingActivityLite[]);
  }

  return index;
}
