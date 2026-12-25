import "server-only";
import { buildLineStringGeoJson, computeBbox } from "@/lib/analytics/geo";
import { computeActivityMetrics } from "@/lib/analytics/metrics";
import type { AnalyticsSettings } from "@/lib/analytics/types";
import { isPgUniqueViolation, query, queryOne } from "@/lib/db";
import { defaultActivityName } from "@/lib/format";
import { STRAVA_API_BASE, StravaHttpError, stravaGetJson } from "@/lib/strava/api";
import { normalizeStravaSport, stravaStreamsToRawPoints } from "@/lib/strava/normalize";
import type { StravaActivityDetail, StravaActivityListItem } from "@/lib/strava/types";

const STREAM_KEYS = [
  "time",
  "distance",
  "latlng",
  "altitude",
  "velocity_smooth",
  "heartrate",
  "cadence",
  "watts",
  "temp",
  "moving",
  "grade_smooth",
].join(",");

export interface ExistingStravaActivity {
  id: string;
  source: string;
  external_id: string | null;
}

export interface ProcessStravaOptions {
  userId: string;
  listItem: StravaActivityListItem;
  accessToken: string;
  settings: AnalyticsSettings;
  /** true solo cuando la actividad ya existe como strava_api y se quiere sobrescribir. */
  resync: boolean;
  existing: ExistingStravaActivity | null;
}

export interface ProcessStravaResult {
  outcome: "created" | "updated" | "skipped" | "failed";
  message?: string;
}

function round(value: number | null | undefined, digits = 1): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

async function fetchDetail(id: number, accessToken: string): Promise<StravaActivityDetail> {
  const { data } = await stravaGetJson<StravaActivityDetail>(
    `${STRAVA_API_BASE}/activities/${id}`,
    accessToken,
  );
  return data;
}

async function fetchStreams(id: number, accessToken: string): Promise<unknown> {
  const { data } = await stravaGetJson<unknown>(
    `${STRAVA_API_BASE}/activities/${id}/streams?keys=${STREAM_KEYS}&key_by_type=true`,
    accessToken,
  );
  return data;
}

async function setGeometry(
  userId: string,
  activityId: string,
  geojson: { type: "LineString"; coordinates: [number, number][] } | null,
): Promise<boolean> {
  if (!geojson) return true;
  try {
    const rows = await query<{ ok: boolean }>(
      `select public.set_activity_geometry($1::uuid, $2::uuid, $3::jsonb, $4::double precision) as ok`,
      [userId, activityId, JSON.stringify(geojson), 0.0001],
    );
    return rows[0]?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Procesa una actividad de Strava:
 * 1. Descarga detalle + streams (los 429/401/403 se propagan para abortar el lote).
 * 2. Normaliza streams al esquema canónico y ejecuta el motor de métricas.
 * 3. Si existe como strava_api y `resync`, actualiza actividad/streams/geometría.
 * 4. Si es nueva, evita duplicados por firma (inicio + distancia) y enlaza el
 *    `external_id` con una actividad FIT ya importada; si no, inserta todo.
 */
export async function processStravaActivity(
  options: ProcessStravaOptions,
): Promise<ProcessStravaResult> {
  const { userId, listItem, accessToken, settings, resync, existing } = options;
  const externalId = String(listItem.id);

  let detail: StravaActivityDetail;
  try {
    detail = await fetchDetail(listItem.id, accessToken);
  } catch (error) {
    if (error instanceof StravaHttpError) {
      if (error.status === 429 || error.status === 401 || error.status === 403) throw error;
      if (error.status === 404) return { outcome: "skipped", message: "Detalle no disponible." };
    }
    throw error;
  }

  if (detail.manual === true) {
    return { outcome: "skipped", message: "Actividad manual sin streams." };
  }

  let streams: unknown;
  try {
    streams = await fetchStreams(listItem.id, accessToken);
  } catch (error) {
    if (error instanceof StravaHttpError) {
      if (error.status === 429 || error.status === 401 || error.status === 403) throw error;
      if (error.status === 404) return { outcome: "skipped", message: "Sin streams." };
    }
    throw error;
  }

  const sportType =
    normalizeStravaSport(detail) !== "other"
      ? normalizeStravaSport(detail)
      : normalizeStravaSport(listItem);
  const normalized = stravaStreamsToRawPoints(streams, sportType);
  if (normalized.points.length < 2) {
    return {
      outcome: "skipped",
      message: normalized.warnings[0] ?? "Streams sin muestras utilizables.",
    };
  }

  const startedAtMs = Date.parse(detail.start_date ?? listItem.start_date ?? "");
  if (!Number.isFinite(startedAtMs)) {
    return { outcome: "failed", message: "La actividad no tiene fecha de inicio válida." };
  }
  const startedAtIso = new Date(startedAtMs).toISOString();

  const metrics = computeActivityMetrics(normalized.points, settings);
  const summary = metrics.summary;
  const columns = metrics.streams.columns;
  const geojson = buildLineStringGeoJson(columns.lat, columns.lon);
  const bbox = geojson ? computeBbox(columns.lat, columns.lon) : null;

  const name =
    (detail.name ?? listItem.name ?? "").trim() || defaultActivityName(sportType, startedAtIso);
  const notes = typeof detail.description === "string" ? detail.description : "";

  const metadata: Record<string, unknown> = {
    sourceFormat: "strava_api",
    stravaActivityId: detail.id,
    stravaSportType: detail.sport_type ?? listItem.sport_type ?? null,
    stravaType: detail.type ?? listItem.type ?? null,
    stravaTimezone: detail.timezone ?? null,
    stravaElapsedTimeS: detail.elapsed_time ?? listItem.elapsed_time ?? null,
    stravaMovingTimeS: detail.moving_time ?? listItem.moving_time ?? null,
    stravaAverageSpeedMs: detail.average_speed ?? listItem.average_speed ?? null,
    stravaMaxSpeedMs: detail.max_speed ?? null,
    stravaCalories: detail.calories ?? null,
    stravaDeviceName: detail.device_name ?? null,
    stravaGearId: detail.gear_id ?? null,
    stravaPrivate: detail.private ?? null,
    streamWarnings: normalized.warnings,
    notes,
    description: notes,
    importedAt: new Date().toISOString(),
  };

  const distanceM = round(summary.distanceM) ?? 0;
  const bboxJson = geojson && bbox ? JSON.stringify(bbox) : null;
  const metadataJson = JSON.stringify(metadata);
  const timezone = detail.timezone ?? null;
  const elapsedTimeS = Math.max(0, Math.round(summary.elapsedTimeS));
  const movingTimeS = Math.max(0, Math.round(summary.movingTimeS));
  const elevationGainM = round(summary.elevationGainM) ?? 0;
  const elevationLossM = round(summary.elevationLossM) ?? 0;
  const minElevM = round(summary.minElevM);
  const maxElevM = round(summary.maxElevM);
  const avgPace = round(summary.avgPaceSPerKm);
  const avgGap = round(summary.avgGapSPerKm);
  const avgHr = round(summary.avgHr);
  const maxHr = round(summary.maxHr);
  const avgCadence = round(summary.avgCadence);
  const avgPower = round(summary.avgPower);
  const avgStride = round(summary.avgStrideM, 2);
  const trimp = round(summary.trimp);
  const rtss = round(summary.rtss);
  const decoupling = round(summary.aerobicDecouplingPct, 2);

  const insertStream = async (activityId: string): Promise<void> => {
    await query(
      `insert into public.activity_streams
         (activity_id, user_id, points_json, splits_km, best_efforts, zones, grade_distribution)
       values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb)`,
      [
        activityId,
        userId,
        JSON.stringify(columns),
        JSON.stringify(metrics.splits),
        JSON.stringify(metrics.bestEfforts),
        JSON.stringify(metrics.zones),
        JSON.stringify(metrics.gradeDistribution),
      ],
    );
  };

  const upsertStream = async (activityId: string): Promise<void> => {
    await query(
      `insert into public.activity_streams
         (activity_id, user_id, points_json, splits_km, best_efforts, zones, grade_distribution)
       values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb)
       on conflict (activity_id) do update set
         user_id = excluded.user_id,
         points_json = excluded.points_json,
         splits_km = excluded.splits_km,
         best_efforts = excluded.best_efforts,
         zones = excluded.zones,
         grade_distribution = excluded.grade_distribution`,
      [
        activityId,
        userId,
        JSON.stringify(columns),
        JSON.stringify(metrics.splits),
        JSON.stringify(metrics.bestEfforts),
        JSON.stringify(metrics.zones),
        JSON.stringify(metrics.gradeDistribution),
      ],
    );
  };

  /* ---------------------- Actualización (re-sync) ---------------------- */
  if (existing && resync && existing.source === "strava_api") {
    try {
      await query(
        `update public.activities set
           source = 'strava_api', external_id = $3, file_hash = null, name = $4,
           sport_type = $5, started_at = $6::timestamptz, timezone = $7,
           elapsed_time_s = $8, moving_time_s = $9, distance_m = $10,
           elevation_gain_m = $11, elevation_loss_m = $12, min_elev_m = $13, max_elev_m = $14,
           avg_pace_s_km = $15, avg_gap_s_km = $16, avg_hr = $17, max_hr = $18,
           avg_cadence_spm = $19, avg_power_w = $20, avg_stride_m = $21,
           trimp = $22, rtss = $23, aerobic_decoupling_pct = $24,
           bbox = $25::jsonb, storage_path = null, metadata = $26::jsonb
         where id = $1 and user_id = $2`,
        [
          existing.id,
          userId,
          externalId,
          name,
          sportType,
          startedAtIso,
          timezone,
          elapsedTimeS,
          movingTimeS,
          distanceM,
          elevationGainM,
          elevationLossM,
          minElevM,
          maxElevM,
          avgPace,
          avgGap,
          avgHr,
          maxHr,
          avgCadence,
          avgPower,
          avgStride,
          trimp,
          rtss,
          decoupling,
          bboxJson,
          metadataJson,
        ],
      );
      await upsertStream(existing.id);
    } catch {
      return { outcome: "failed", message: "No se pudo actualizar la actividad." };
    }

    const geometryOk = await setGeometry(userId, existing.id, geojson);
    return geometryOk
      ? { outcome: "updated" }
      : { outcome: "updated", message: "Geometría no actualizada." };
  }

  /* ------------------ Nueva: evitar duplicado por firma --------------- */
  const roundedDistance = Math.round(distanceM);
  let signatureRow: { id: string; external_id: string | null } | null;
  try {
    signatureRow = await queryOne<{ id: string; external_id: string | null }>(
      `select id, external_id
         from public.activities
        where user_id = $1 and started_at = $2::timestamptz and distance_rounded = $3
        limit 1`,
      [userId, startedAtIso, roundedDistance],
    );
  } catch {
    return { outcome: "failed", message: "No se pudo comprobar duplicados." };
  }
  if (signatureRow) {
    if (!signatureRow.external_id) {
      // Enlaza la actividad FIT ya importada con el ID de Strava para no
      // reintentar su descarga en futuras sincronizaciones.
      try {
        await query(
          `update public.activities set external_id = $3 where id = $1 and user_id = $2`,
          [signatureRow.id, userId, externalId],
        );
      } catch {
        // el enlace es una optimización; no invalida el lote
      }
    }
    return { outcome: "skipped", message: "Duplicado por inicio y distancia." };
  }

  /* ------------------------------ Insertar ---------------------------- */
  const newId = crypto.randomUUID();
  try {
    await query(
      `insert into public.activities (
         id, user_id, source, external_id, file_hash, name, sport_type, started_at, timezone,
         elapsed_time_s, moving_time_s, distance_m, elevation_gain_m, elevation_loss_m,
         min_elev_m, max_elev_m, avg_pace_s_km, avg_gap_s_km, avg_hr, max_hr,
         avg_cadence_spm, avg_power_w, avg_stride_m, trimp, rtss, aerobic_decoupling_pct,
         bbox, storage_path, metadata
       ) values (
         $1, $2, 'strava_api', $3, $4, $5, $6, $7::timestamptz, $8,
         $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $18, $19,
         $20, $21, $22, $23, $24, $25,
         $26::jsonb, $27, $28::jsonb
       )`,
      [
        newId,
        userId,
        externalId,
        null,
        name,
        sportType,
        startedAtIso,
        timezone,
        elapsedTimeS,
        movingTimeS,
        distanceM,
        elevationGainM,
        elevationLossM,
        minElevM,
        maxElevM,
        avgPace,
        avgGap,
        avgHr,
        maxHr,
        avgCadence,
        avgPower,
        avgStride,
        trimp,
        rtss,
        decoupling,
        bboxJson,
        null,
        metadataJson,
      ],
    );
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { outcome: "skipped", message: "Duplicado detectado al guardar." };
    }
    return { outcome: "failed", message: "No se pudo guardar la actividad." };
  }

  try {
    await insertStream(newId);
  } catch {
    await query("delete from public.activities where id = $1 and user_id = $2", [newId, userId]).catch(
      () => undefined,
    );
    return { outcome: "failed", message: "No se pudieron guardar los streams." };
  }

  const geometryOk = await setGeometry(userId, newId, geojson);
  if (!geometryOk) {
    await query("delete from public.activities where id = $1 and user_id = $2", [newId, userId]).catch(
      () => undefined,
    );
    return { outcome: "failed", message: "No se pudo guardar la geometría PostGIS." };
  }

  return { outcome: "created" };
}
