import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { FitSavePayload } from "@/lib/fit/payload-schema";
import { collectExistingLookup, type ExistingActivityLite } from "@/lib/fit/dedup";
import { sanitizeFileName } from "@/lib/format";
import { isPgUniqueViolation, query, withTransaction } from "@/lib/db";
import { deleteStoredFit, writeStoredFit } from "@/lib/server/storage";
import { buildFitStoragePath } from "@/lib/storage-path";

export class FitPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FitPayloadError";
  }
}

export interface SaveFitResult {
  status: "saved" | "duplicate";
  activityId?: string;
  message?: string;
}

function roundNullable(value: number | null | undefined, digits = 1): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Nombre seguro del .fit (sin .gz) para el almacenamiento local. */
export function ensureFitFileName(baseName: string): string {
  const safe = sanitizeFileName(baseName.replace(/\.gz$/i, ""));
  return /\.fit$/i.test(safe) ? safe : `${safe}.fit`;
}

export interface ExistingLookupItem {
  fileHash: string;
  externalId?: string | null;
  startedAtMs?: number;
}

/**
 * Candidatos existentes del usuario para deduplicar la vista previa. Tres
 * consultas acotadas (hashes, IDs externos y ventana temporal) unidas por id.
 */
export async function findExistingActivities(
  userId: string,
  items: ExistingLookupItem[],
): Promise<ExistingActivityLite[]> {
  if (items.length === 0) return [];

  const { hashes, externalIds, startedAtRange } = collectExistingLookup(
    items.map((item) => ({
      fileHash: item.fileHash,
      externalId: item.externalId ?? null,
      startedAtMs: item.startedAtMs ?? Number.NaN,
    })),
  );

  const byId = new Map<string, ExistingActivityLite>();
  const addRows = (rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      const id = String(row.id);
      const startedAt = row.started_at instanceof Date ? row.started_at.toISOString() : String(row.started_at);
      byId.set(id, {
        id,
        file_hash: (row.file_hash as string | null) ?? null,
        external_id: (row.external_id as string | null) ?? null,
        started_at: startedAt,
        distance_m: Number(row.distance_m) || 0,
        name: (row.name as string | null) ?? null,
      });
    }
  };

  if (hashes.length > 0) {
    const rows = await query<Record<string, unknown>>(
      `select id, file_hash, external_id, started_at, distance_m, name
         from public.activities
        where user_id = $1 and file_hash = any($2::text[])`,
      [userId, hashes],
    );
    addRows(rows);
  }

  if (externalIds.length > 0) {
    const rows = await query<Record<string, unknown>>(
      `select id, file_hash, external_id, started_at, distance_m, name
         from public.activities
        where user_id = $1 and external_id = any($2::text[])`,
      [userId, externalIds],
    );
    addRows(rows);
  }

  if (startedAtRange) {
    const rows = await query<Record<string, unknown>>(
      `select id, file_hash, external_id, started_at, distance_m, name
         from public.activities
        where user_id = $1
          and started_at between $2::timestamptz and $3::timestamptz
        limit 5000`,
      [userId, startedAtRange.fromIso, startedAtRange.toIso],
    );
    addRows(rows);
  }

  return Array.from(byId.values());
}

/**
 * Guarda un .fit original en el disco del servidor y persiste actividad +
 * streams + geometría PostGIS en una única transacción. Verifica que el hash
 * SHA-256 recibido coincide con el archivo subido. Ante cualquier error o
 * duplicado borra el archivo escrito (limpieza best-effort).
 */
export async function saveFitActivity(
  userId: string,
  payload: FitSavePayload,
  fitBytes: Uint8Array,
): Promise<SaveFitResult> {
  const actualHash = createHash("sha256").update(fitBytes).digest("hex");
  if (actualHash !== payload.fileHash.toLowerCase()) {
    throw new FitPayloadError("El hash del archivo no coincide con los datos analizados.");
  }
  if (fitBytes.byteLength !== payload.fileSize) {
    throw new FitPayloadError("El tamaño del archivo no coincide con los datos analizados.");
  }

  const startedAtDate = new Date(payload.startedAt);
  if (!Number.isFinite(startedAtDate.getTime())) {
    throw new FitPayloadError("La fecha de inicio de la actividad no es válida.");
  }
  const startedAtIso = startedAtDate.toISOString();

  const activityId = randomUUID();
  const storagePath = buildFitStoragePath(userId, activityId, ensureFitFileName(payload.baseName));
  await writeStoredFit(storagePath, fitBytes);

  try {
    await withTransaction(async (client) => {
      const summary = payload.summary;
      const nowIso = new Date().toISOString();
      const metadata = {
        ...payload.metadata,
        notes: "",
        importedAt: nowIso,
      };
      const bboxJson = payload.geojson && payload.bbox ? JSON.stringify(payload.bbox) : null;

      await client.query(
        `insert into public.activities (
           id, user_id, source, external_id, file_hash, name, sport_type, started_at, timezone,
           elapsed_time_s, moving_time_s, distance_m, elevation_gain_m, elevation_loss_m,
           min_elev_m, max_elev_m, avg_pace_s_km, avg_gap_s_km, avg_hr, max_hr,
           avg_cadence_spm, avg_power_w, avg_stride_m, trimp, rtss, aerobic_decoupling_pct,
           bbox, storage_path, metadata
         ) values (
           $1, $2, 'fit', $3, $4, $5, $6, $7::timestamptz, $8,
           $9, $10, $11, $12, $13,
           $14, $15, $16, $17, $18, $19,
           $20, $21, $22, $23, $24, $25,
           $26::jsonb, $27, $28::jsonb
         )`,
        [
          activityId,
          userId,
          payload.externalId,
          payload.fileHash.toLowerCase(),
          payload.name.trim() || "Carrera",
          payload.sportType,
          startedAtIso,
          payload.timezone,
          Math.max(0, Math.round(summary.elapsedTimeS)),
          Math.max(0, Math.round(summary.movingTimeS)),
          roundNullable(summary.distanceM, 1) ?? 0,
          roundNullable(summary.elevationGainM, 1) ?? 0,
          roundNullable(summary.elevationLossM, 1) ?? 0,
          roundNullable(summary.minElevM, 1),
          roundNullable(summary.maxElevM, 1),
          roundNullable(summary.avgPaceSPerKm, 1),
          roundNullable(summary.avgGapSPerKm, 1),
          roundNullable(summary.avgHr, 1),
          roundNullable(summary.maxHr, 1),
          roundNullable(summary.avgCadence, 1),
          roundNullable(summary.avgPower, 1),
          roundNullable(summary.avgStrideM, 2),
          roundNullable(summary.trimp, 1),
          roundNullable(summary.rtss, 1),
          roundNullable(summary.aerobicDecouplingPct, 2),
          bboxJson,
          storagePath,
          JSON.stringify(metadata),
        ],
      );

      await client.query(
        `insert into public.activity_streams (
           activity_id, user_id, points_json, splits_km, best_efforts, zones, grade_distribution
         ) values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb)`,
        [
          activityId,
          userId,
          JSON.stringify(payload.streams),
          JSON.stringify(payload.splits),
          JSON.stringify(payload.bestEfforts),
          JSON.stringify(payload.zones),
          JSON.stringify(payload.gradeDistribution),
        ],
      );

      if (payload.geojson) {
        const geometry = await client.query<{ ok: boolean }>(
          `select public.set_activity_geometry($1::uuid, $2::uuid, $3::jsonb, $4::double precision) as ok`,
          [userId, activityId, JSON.stringify(payload.geojson), 0.0001],
        );
        if (geometry.rows[0]?.ok !== true) {
          throw new Error("La geometría no se pudo asociar a la actividad recién creada.");
        }
      }
    });
    return { status: "saved", activityId };
  } catch (error) {
    await deleteStoredFit(storagePath);
    if (isPgUniqueViolation(error)) {
      return {
        status: "duplicate",
        message: "La actividad ya existía (coincidencia de hash, ID o inicio/distancia).",
      };
    }
    throw error;
  }
}
