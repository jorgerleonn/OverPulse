import "server-only";
import type {
  ActivityDetail,
  ActivityRecord,
  ActivityStreamRecord,
  BestEffort,
  GradeBucket,
  Split,
  StreamColumns,
  ZoneSummary,
} from "@/lib/analytics/types";
import { emptyZoneSummary, GRADE_BUCKET_DEFINITIONS } from "@/lib/analytics/zones";
import type { Viewer } from "@/lib/auth";
import { getDemoDataset } from "@/lib/demo/data";
import { isSupabaseConfigured } from "@/lib/env";
import { getUserSettings } from "@/lib/data/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Columnas ligeras de `activities` (sin geometrías PostGIS). */
export const ACTIVITY_SELECT_COLUMNS = [
  "id",
  "user_id",
  "source",
  "external_id",
  "file_hash",
  "name",
  "sport_type",
  "started_at",
  "timezone",
  "elapsed_time_s",
  "moving_time_s",
  "distance_m",
  "distance_rounded",
  "elevation_gain_m",
  "elevation_loss_m",
  "min_elev_m",
  "max_elev_m",
  "avg_pace_s_km",
  "avg_gap_s_km",
  "avg_hr",
  "max_hr",
  "avg_cadence_spm",
  "avg_power_w",
  "avg_stride_m",
  "trimp",
  "rtss",
  "aerobic_decoupling_pct",
  "bbox",
  "storage_path",
  "metadata",
  "created_at",
  "updated_at",
].join(", ");

export const STREAM_SELECT_COLUMNS = [
  "activity_id",
  "user_id",
  "points_json",
  "splits_km",
  "best_efforts",
  "zones",
  "grade_distribution",
  "created_at",
  "updated_at",
].join(", ");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidLike(value: string): boolean {
  return UUID_RE.test(value);
}

const PAGE_SIZE = 1000;
const MAX_ROWS = 10_000;

/**
 * Lista todas las actividades del usuario (más recientes primero), paginando
 * para superar el límite de 1000 filas de PostgREST. En modo demo devuelve el
 * historial sintético.
 */
export async function getActivities(viewer: Viewer): Promise<ActivityRecord[]> {
  if (viewer.isDemo || !isSupabaseConfigured()) {
    return getDemoDataset().activities;
  }

  const supabase = await createSupabaseServerClient();
  const rows: ActivityRecord[] = [];

  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("activities")
      .select(ACTIVITY_SELECT_COLUMNS)
      .order("started_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`No se pudieron cargar las actividades: ${error.message}`);
    }
    const chunk = (data ?? []) as unknown as ActivityRecord[];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }

  return rows;
}

function emptyStreamColumns(): StreamColumns {
  return {
    t: [],
    lat: [],
    lon: [],
    dist: [],
    alt: [],
    alt_smooth: [],
    vel: [],
    grade: [],
    gap_pace: [],
    hr: [],
    cad: [],
    pwr: [],
  };
}

function emptyGradeDistribution(): GradeBucket[] {
  return GRADE_BUCKET_DEFINITIONS.map((definition) => ({
    key: definition.key,
    label: definition.label,
    minPct: definition.minPct,
    maxPct: definition.maxPct,
    seconds: 0,
    distanceM: 0,
    timePct: 0,
    distancePct: 0,
  }));
}

/** Stream vacío coherente para actividades sin telemetría (p. ej. Strava sin streams). */
async function buildEmptyStreamRecord(
  viewer: Viewer,
  activityId: string,
): Promise<ActivityStreamRecord> {
  const settings = await getUserSettings(viewer);
  const now = new Date().toISOString();
  return {
    activity_id: activityId,
    user_id: viewer.userId,
    points_json: emptyStreamColumns(),
    splits_km: [],
    best_efforts: [],
    zones: emptyZoneSummary(settings),
    grade_distribution: emptyGradeDistribution(),
    created_at: now,
    updated_at: now,
  };
}

/**
 * Detalle completo de una actividad (fila + streams). Devuelve `null` si no
 * existe o pertenece a otro usuario (RLS). En modo demo busca por `demo-XXXX`.
 */
export async function getActivityDetail(
  viewer: Viewer,
  activityId: string,
): Promise<ActivityDetail | null> {
  if (viewer.isDemo || !isSupabaseConfigured()) {
    const detail = getDemoDataset().details.get(activityId);
    return detail ?? null;
  }

  if (!isUuidLike(activityId)) return null;

  const supabase = await createSupabaseServerClient();
  const { data: activity, error: activityError } = await supabase
    .from("activities")
    .select(ACTIVITY_SELECT_COLUMNS)
    .eq("id", activityId)
    .eq("user_id", viewer.userId)
    .maybeSingle();

  if (activityError) {
    throw new Error(`No se pudo cargar la actividad: ${activityError.message}`);
  }
  if (!activity) return null;

  const { data: stream, error: streamError } = await supabase
    .from("activity_streams")
    .select(STREAM_SELECT_COLUMNS)
    .eq("activity_id", activityId)
    .eq("user_id", viewer.userId)
    .maybeSingle();

  if (streamError) {
    throw new Error(`No se pudieron cargar los streams: ${streamError.message}`);
  }

  const streams = stream
    ? (stream as unknown as ActivityStreamRecord)
    : await buildEmptyStreamRecord(viewer, activityId);

  return {
    activity: activity as unknown as ActivityRecord,
    streams,
    isDemo: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Datos para /analytics                                                      */
/* -------------------------------------------------------------------------- */

export interface ActivityAnalyticsItem {
  activity: ActivityRecord;
  bestEfforts: BestEffort[];
  splits: Split[];
  zones: ZoneSummary | null;
}

/**
 * Actividades + best efforts/splits/zonas (sin `points_json` para no arrastrar
 * megabytes al servidor). En demo se reutiliza el dataset en memoria.
 */
export async function getActivityAnalyticsItems(viewer: Viewer): Promise<ActivityAnalyticsItem[]> {
  if (viewer.isDemo || !isSupabaseConfigured()) {
    const dataset = getDemoDataset();
    return dataset.activities.map((activity) => {
      const detail = dataset.details.get(activity.id);
      return {
        activity,
        bestEfforts: detail?.streams.best_efforts ?? [],
        splits: detail?.streams.splits_km ?? [],
        zones: detail?.streams.zones ?? null,
      };
    });
  }

  const supabase = await createSupabaseServerClient();
  const activities = await getActivities(viewer);
  if (activities.length === 0) return [];

  const byId = new Map<string, { bestEfforts: BestEffort[]; splits: Split[]; zones: ZoneSummary | null }>();
  const ids = activities.map((activity) => activity.id);

  for (let offset = 0; offset < ids.length; offset += 80) {
    const chunk = ids.slice(offset, offset + 80);
    const { data, error } = await supabase
      .from("activity_streams")
      .select("activity_id, best_efforts, splits_km, zones")
      .in("activity_id", chunk);
    if (error) {
      throw new Error(`No se pudieron cargar los streams para progreso: ${error.message}`);
    }
    for (const row of (data ?? []) as unknown as Array<{
      activity_id: string;
      best_efforts: BestEffort[] | null;
      splits_km: Split[] | null;
      zones: ZoneSummary | null;
    }>) {
      byId.set(row.activity_id, {
        bestEfforts: row.best_efforts ?? [],
        splits: row.splits_km ?? [],
        zones: row.zones ?? null,
      });
    }
  }

  return activities.map((activity) => {
    const streams = byId.get(activity.id);
    return {
      activity,
      bestEfforts: streams?.bestEfforts ?? [],
      splits: streams?.splits ?? [],
      zones: streams?.zones ?? null,
    };
  });
}
