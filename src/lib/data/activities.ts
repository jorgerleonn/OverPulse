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
import { emptyZoneSummary, GRADE_BUCKET_DEFINITIONS, hrZonePercents } from "@/lib/analytics/zones";
import type { HrZonePercents } from "@/lib/analytics/zones";
import type { Viewer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getDemoDataset } from "@/lib/demo/data";
import { isDatabaseConfigured } from "@/lib/env";
import { getUserSettings } from "@/lib/data/settings";
import { normalizeActivityRow, normalizeStreamRow } from "@/lib/data/rows";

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

const MAX_ROWS = 10_000;

/**
 * Lista todas las actividades del usuario (más recientes primero). En modo
 * demo devuelve el historial sintético.
 */
export async function getActivities(viewer: Viewer): Promise<ActivityRecord[]> {
  if (viewer.isDemo || !isDatabaseConfigured()) {
    return getDemoDataset().activities;
  }

  const rows = await query<Record<string, unknown>>(
    `select ${ACTIVITY_SELECT_COLUMNS}
       from public.activities
      where user_id = $1
      order by started_at desc
      limit $2`,
    [viewer.userId, MAX_ROWS],
  );
  return rows.map(normalizeActivityRow);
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

/** Stream vacío coherente para actividades sin telemetría. */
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
 * existe o pertenece a otro usuario. En modo demo busca por `demo-XXXX`.
 */
export async function getActivityDetail(
  viewer: Viewer,
  activityId: string,
): Promise<ActivityDetail | null> {
  if (viewer.isDemo || !isDatabaseConfigured()) {
    const detail = getDemoDataset().details.get(activityId);
    return detail ?? null;
  }

  if (!isUuidLike(activityId)) return null;

  const activity = await queryOne<Record<string, unknown>>(
    `select ${ACTIVITY_SELECT_COLUMNS}
       from public.activities
      where id = $1 and user_id = $2
      limit 1`,
    [activityId, viewer.userId],
  );
  if (!activity) return null;

  const stream = await queryOne<Record<string, unknown>>(
    `select ${STREAM_SELECT_COLUMNS}
       from public.activity_streams
      where activity_id = $1 and user_id = $2
      limit 1`,
    [activityId, viewer.userId],
  );

  const streams = stream
    ? normalizeStreamRow(stream)
    : await buildEmptyStreamRecord(viewer, activityId);

  return {
    activity: normalizeActivityRow(activity),
    streams,
    isDemo: false,
  };
}

/**
 * Porcentajes por zonas cardiacas (Z1..Z5) de las actividades indicadas.
 * Solo devuelve entradas para actividades con datos de FC. En demo usa el
 * dataset sintético; en producción una consulta ligera a `activity_streams`.
 */
export async function getActivityHrZonePercents(
  viewer: Viewer,
  activityIds: string[],
): Promise<Record<string, HrZonePercents>> {
  const result: Record<string, HrZonePercents> = {};
  if (activityIds.length === 0) return result;

  if (viewer.isDemo || !isDatabaseConfigured()) {
    const dataset = getDemoDataset();
    for (const id of activityIds) {
      const percents = hrZonePercents(dataset.details.get(id)?.streams.zones);
      if (percents) result[id] = percents;
    }
    return result;
  }

  for (let offset = 0; offset < activityIds.length; offset += 200) {
    const chunk = activityIds.slice(offset, offset + 200);
    const rows = await query<{ activity_id: string; zones: ZoneSummary | null }>(
      `select activity_id, zones
         from public.activity_streams
        where user_id = $1 and activity_id = any($2::uuid[])`,
      [viewer.userId, chunk],
    );
    for (const row of rows) {
      const percents = hrZonePercents(row.zones);
      if (percents) result[row.activity_id] = percents;
    }
  }

  return result;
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
  if (viewer.isDemo || !isDatabaseConfigured()) {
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

  const activities = await getActivities(viewer);
  if (activities.length === 0) return [];

  const byId = new Map<
    string,
    { bestEfforts: BestEffort[]; splits: Split[]; zones: ZoneSummary | null }
  >();
  const ids = activities.map((activity) => activity.id);

  for (let offset = 0; offset < ids.length; offset += 200) {
    const chunk = ids.slice(offset, offset + 200);
    const rows = await query<{
      activity_id: string;
      best_efforts: BestEffort[] | null;
      splits_km: Split[] | null;
      zones: ZoneSummary | null;
    }>(
      `select activity_id, best_efforts, splits_km, zones
         from public.activity_streams
        where user_id = $1 and activity_id = any($2::uuid[])`,
      [viewer.userId, chunk],
    );
    for (const row of rows) {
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
