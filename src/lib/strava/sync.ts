import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildLineStringGeoJson, computeBbox } from "@/lib/analytics/geo";
import { computeActivityMetrics } from "@/lib/analytics/metrics";
import type { AnalyticsSettings } from "@/lib/analytics/types";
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
  supabase: SupabaseClient;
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
  supabase: SupabaseClient,
  activityId: string,
  geojson: { type: "LineString"; coordinates: [number, number][] } | null,
): Promise<boolean> {
  if (!geojson) return true;
  const { data, error } = await supabase.rpc("set_activity_geometry", {
    p_activity_id: activityId,
    p_geojson: geojson,
    p_tolerance: 0.0001,
  });
  return !error && data !== false;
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
  const { supabase, userId, listItem, accessToken, settings, resync, existing } = options;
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

  const activityFields: Record<string, unknown> = {
    source: "strava_api",
    external_id: externalId,
    file_hash: null,
    name,
    sport_type: sportType,
    started_at: startedAtIso,
    timezone: detail.timezone ?? null,
    elapsed_time_s: Math.max(0, Math.round(summary.elapsedTimeS)),
    moving_time_s: Math.max(0, Math.round(summary.movingTimeS)),
    distance_m: round(summary.distanceM) ?? 0,
    elevation_gain_m: round(summary.elevationGainM) ?? 0,
    elevation_loss_m: round(summary.elevationLossM) ?? 0,
    min_elev_m: round(summary.minElevM),
    max_elev_m: round(summary.maxElevM),
    avg_pace_s_km: round(summary.avgPaceSPerKm),
    avg_gap_s_km: round(summary.avgGapSPerKm),
    avg_hr: round(summary.avgHr),
    max_hr: round(summary.maxHr),
    avg_cadence_spm: round(summary.avgCadence),
    avg_power_w: round(summary.avgPower),
    avg_stride_m: round(summary.avgStrideM, 2),
    trimp: round(summary.trimp),
    rtss: round(summary.rtss),
    aerobic_decoupling_pct: round(summary.aerobicDecouplingPct, 2),
    bbox: geojson ? bbox : null,
    storage_path: null,
    metadata,
  };

  const streamFields = (activityId: string) => ({
    activity_id: activityId,
    user_id: userId,
    points_json: columns,
    splits_km: metrics.splits,
    best_efforts: metrics.bestEfforts,
    zones: metrics.zones,
    grade_distribution: metrics.gradeDistribution,
  });

  /* ---------------------- Actualización (re-sync) ---------------------- */
  if (existing && resync && existing.source === "strava_api") {
    const { error: updateError } = await supabase
      .from("activities")
      .update(activityFields)
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (updateError) {
      return { outcome: "failed", message: "No se pudo actualizar la actividad." };
    }

    const { error: upsertError } = await supabase
      .from("activity_streams")
      .upsert(streamFields(existing.id), { onConflict: "activity_id" });
    if (upsertError) {
      return { outcome: "failed", message: "No se pudieron actualizar los streams." };
    }

    const geometryOk = await setGeometry(supabase, existing.id, geojson);
    return geometryOk
      ? { outcome: "updated" }
      : { outcome: "updated", message: "Geometría no actualizada." };
  }

  /* ------------------ Nueva: evitar duplicado por firma --------------- */
  const roundedDistance = Math.round(summary.distanceM);
  const { data: signatureRow, error: signatureError } = await supabase
    .from("activities")
    .select("id, external_id")
    .eq("user_id", userId)
    .eq("started_at", startedAtIso)
    .eq("distance_rounded", roundedDistance)
    .limit(1)
    .maybeSingle();

  if (signatureError) {
    return { outcome: "failed", message: "No se pudo comprobar duplicados." };
  }
  if (signatureRow) {
    const row = signatureRow as unknown as { id: string; external_id: string | null };
    if (!row.external_id) {
      // Enlaza la actividad FIT ya importada con el ID de Strava para no
      // reintentar su descarga en futuras sincronizaciones.
      await supabase
        .from("activities")
        .update({ external_id: externalId })
        .eq("id", row.id)
        .eq("user_id", userId);
    }
    return { outcome: "skipped", message: "Duplicado por inicio y distancia." };
  }

  /* ------------------------------ Insertar ---------------------------- */
  const newId = crypto.randomUUID();
  const { error: insertError } = await supabase.from("activities").insert({
    id: newId,
    user_id: userId,
    ...activityFields,
  });

  if (insertError) {
    if (insertError.code === "23505") {
      return { outcome: "skipped", message: "Duplicado detectado al guardar." };
    }
    return { outcome: "failed", message: "No se pudo guardar la actividad." };
  }

  const { error: streamError } = await supabase.from("activity_streams").insert(streamFields(newId));
  if (streamError) {
    await supabase.from("activities").delete().eq("id", newId).eq("user_id", userId);
    return { outcome: "failed", message: "No se pudieron guardar los streams." };
  }

  const geometryOk = await setGeometry(supabase, newId, geojson);
  if (!geometryOk) {
    await supabase.from("activities").delete().eq("id", newId).eq("user_id", userId);
    return { outcome: "failed", message: "No se pudo guardar la geometría PostGIS." };
  }

  return { outcome: "created" };
}
