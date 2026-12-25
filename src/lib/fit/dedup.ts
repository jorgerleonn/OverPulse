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

export interface ExistingLookupCriteria {
  /** Hashes SHA-256 únicos (en minúsculas) a buscar. */
  hashes: string[];
  /** IDs externos (Strava) únicos a buscar. */
  externalIds: string[];
  /** Ventana temporal ±2 s alrededor de los inicios del lote. */
  startedAtRange: { fromIso: string; toIso: string } | null;
}

/**
 * Calcula los criterios de búsqueda de candidatos existentes para deduplicar
 * el lote (hash, ID externo y ventana de inicio). Función pura: la consulta
 * a PostgreSQL se hace en el servidor (`findExistingActivities`).
 */
export function collectExistingLookup(
  payloads: Array<Pick<ParsedActivityPayload, "fileHash" | "externalId" | "startedAtMs">>,
): ExistingLookupCriteria {
  const hashes = Array.from(
    new Set(
      payloads
        .map((row) => (row.fileHash ?? "").toLowerCase())
        .filter((hash) => hash.length > 0),
    ),
  );
  const externalIds = Array.from(
    new Set(
      payloads
        .map((row) => row.externalId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  );
  const times = payloads
    .map((row) => row.startedAtMs)
    .filter((ms) => Number.isFinite(ms));

  return {
    hashes,
    externalIds,
    startedAtRange:
      times.length > 0
        ? {
            fromIso: new Date(Math.min(...times) - 2000).toISOString(),
            toIso: new Date(Math.max(...times) + 2000).toISOString(),
          }
        : null,
  };
}
