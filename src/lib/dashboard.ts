import type { ActivityRecord } from "@/lib/analytics/types";
import { addUtcDays } from "@/lib/analytics/math";
import { startOfUtcWeek, utcDateKey } from "@/lib/format";

/* --------------------------------------------------------------------------
 * Lógica pura del dashboard (sin React, apta para cliente y tests)
 * -------------------------------------------------------------------------- */

export type PeriodId = "7d" | "4w" | "12w" | "ytd" | "all" | "custom";

export const PERIOD_OPTIONS: ReadonlyArray<{ id: PeriodId; label: string; shortLabel: string }> = [
  { id: "7d", label: "Últimos 7 días", shortLabel: "7d" },
  { id: "4w", label: "Últimas 4 semanas", shortLabel: "4s" },
  { id: "12w", label: "Últimas 12 semanas", shortLabel: "12s" },
  { id: "ytd", label: "Año en curso", shortLabel: "YTD" },
  { id: "all", label: "Todo el historial", shortLabel: "Todo" },
  { id: "custom", label: "Rango personalizado", shortLabel: "Custom" },
];

export interface ResolvedPeriod {
  period: PeriodId;
  /** Límites efectivos para filtrar actividades por `started_at` (ms UTC). */
  fromMs: number;
  toMs: number;
  /** Claves YYYY-MM-DD para gráficas (null en "all" hasta conocer la primera actividad). */
  startKey: string | null;
  endKey: string;
  fromInput: string;
  toInput: string;
}

function dateKeyToUtc(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year || 1970, (month || 1) - 1, day || 1));
}

function isDateKey(value: string | null | undefined): value is string {
  if (!value) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dateKeyToUtc(value);
  return Number.isFinite(date.getTime()) && utcDateKey(date) === value;
}

function startOfDayMs(key: string): number {
  return dateKeyToUtc(key).getTime();
}

function endOfDayMs(key: string): number {
  return startOfDayMs(key) + 86_400_000 - 1;
}

/**
 * Calcula el rango del periodo seleccionado respecto a `nowIso` (UTC).
 * Los rangos personalizados se limitan a [2000-01-01, hoy] y se ordenan.
 */
export function resolvePeriod(
  period: PeriodId,
  nowIso: string,
  customFrom?: string | null,
  customTo?: string | null,
): ResolvedPeriod {
  const now = new Date(nowIso);
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const todayKey = utcDateKey(today);
  const latestAllowed = todayKey;
  const earliestAllowed = "2000-01-01";

  if (period === "custom") {
    let fromKey = isDateKey(customFrom) ? customFrom : addUtcDays(todayKey, -29);
    let toKey = isDateKey(customTo) ? customTo : todayKey;
    if (fromKey < earliestAllowed) fromKey = earliestAllowed;
    if (toKey > latestAllowed) toKey = latestAllowed;
    if (toKey < earliestAllowed) toKey = earliestAllowed;
    if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
    return {
      period,
      fromMs: startOfDayMs(fromKey),
      toMs: endOfDayMs(toKey),
      startKey: fromKey,
      endKey: toKey,
      fromInput: fromKey,
      toInput: toKey,
    };
  }

  if (period === "all") {
    return {
      period,
      fromMs: Number.NEGATIVE_INFINITY,
      toMs: endOfDayMs(todayKey),
      startKey: null,
      endKey: todayKey,
      fromInput: earliestAllowed,
      toInput: todayKey,
    };
  }

  let startKey: string;
  if (period === "ytd") {
    startKey = `${today.getUTCFullYear()}-01-01`;
    if (startKey < earliestAllowed) startKey = earliestAllowed;
  } else {
    const days = period === "7d" ? 7 : period === "4w" ? 28 : 84;
    startKey = addUtcDays(todayKey, -(days - 1));
  }

  return {
    period,
    fromMs: startOfDayMs(startKey),
    toMs: endOfDayMs(todayKey),
    startKey,
    endKey: todayKey,
    fromInput: startKey,
    toInput: todayKey,
  };
}

export function filterActivitiesByPeriod(
  activities: ActivityRecord[],
  range: Pick<ResolvedPeriod, "fromMs" | "toMs">,
): ActivityRecord[] {
  return activities.filter((activity) => {
    const ms = Date.parse(activity.started_at);
    return Number.isFinite(ms) && ms >= range.fromMs && ms <= range.toMs;
  });
}

/* -------------------------------------------------------------------------- */
/* Agregados                                                                  */
/* -------------------------------------------------------------------------- */

export interface PeriodSummary {
  count: number;
  distanceM: number;
  movingTimeS: number;
  elevationGainM: number;
  elevationLossM: number;
  avgPaceSPerKm: number | null;
  avgGapSPerKm: number | null;
  avgHr: number | null;
  totalRtss: number;
  totalTrimp: number;
  avgDurationS: number | null;
  avgDistanceM: number | null;
  elevationPerKm: number | null;
  longestActivityM: number;
}

/** Suma y promedia las métricas de un conjunto de actividades. */
export function summarizeActivities(activities: ActivityRecord[]): PeriodSummary {
  let distanceM = 0;
  let movingTimeS = 0;
  let elevationGainM = 0;
  let elevationLossM = 0;
  let totalRtss = 0;
  let totalTrimp = 0;
  let hrWeighted = 0;
  let hrWeight = 0;
  let gapDistanceM = 0;
  let gapTimeS = 0;
  let longestActivityM = 0;

  for (const activity of activities) {
    distanceM += activity.distance_m;
    movingTimeS += activity.moving_time_s;
    elevationGainM += activity.elevation_gain_m;
    elevationLossM += activity.elevation_loss_m;
    totalRtss += activity.rtss ?? 0;
    totalTrimp += activity.trimp ?? 0;
    if (activity.avg_hr !== null && activity.avg_hr > 0 && activity.moving_time_s > 0) {
      hrWeighted += activity.avg_hr * activity.moving_time_s;
      hrWeight += activity.moving_time_s;
    }
    if (
      activity.avg_gap_s_km !== null &&
      activity.avg_gap_s_km > 0 &&
      activity.moving_time_s > 0
    ) {
      const gapSpeed = 1000 / activity.avg_gap_s_km;
      gapDistanceM += gapSpeed * activity.moving_time_s;
      gapTimeS += activity.moving_time_s;
    }
    if (activity.distance_m > longestActivityM) longestActivityM = activity.distance_m;
  }

  const count = activities.length;
  const avgPaceSPerKm =
    movingTimeS > 0 && distanceM > 0 ? movingTimeS / (distanceM / 1000) : null;
  const avgGapSPerKm =
    gapTimeS > 0 && gapDistanceM > 0 ? gapTimeS / (gapDistanceM / 1000) : null;
  const km = distanceM / 1000;

  return {
    count,
    distanceM,
    movingTimeS,
    elevationGainM,
    elevationLossM,
    avgPaceSPerKm,
    avgGapSPerKm,
    avgHr: hrWeight > 0 ? hrWeighted / hrWeight : null,
    totalRtss,
    totalTrimp,
    avgDurationS: count > 0 ? movingTimeS / count : null,
    avgDistanceM: count > 0 ? distanceM / count : null,
    elevationPerKm: km > 0 ? elevationGainM / km : null,
    longestActivityM,
  };
}

/* -------------------------------------------------------------------------- */
/* Volumen por semana / mes                                                   */
/* -------------------------------------------------------------------------- */

export type VolumeMode = "week" | "month";

export interface VolumeBucket {
  key: string;
  label: string;
  fullLabel: string;
  startDate: string;
  endDate: string;
  distanceM: number;
  elevationGainM: number;
  movingTimeS: number;
  rtss: number;
  count: number;
}

function parseUtcDateKey(key: string): Date {
  return dateKeyToUtc(key);
}

/**
 * Genera buckets continuos (incluidos los vacíos) entre `startKey` y `endKey`
 * y reparte las actividades por semana (lunes) o mes.
 */
export function buildVolumeBuckets(
  activities: ActivityRecord[],
  mode: VolumeMode,
  startKey: string,
  endKey: string,
): VolumeBucket[] {
  let from = startKey;
  let to = endKey;
  if (from > to) [from, to] = [to, from];

  const buckets = new Map<string, VolumeBucket>();
  const ordered: VolumeBucket[] = [];

  if (mode === "week") {
    const first = startOfUtcWeek(parseUtcDateKey(from));
    const last = startOfUtcWeek(parseUtcDateKey(to));
    const maxWeeks = 1200;
    let cursor = first;
    let guard = 0;
    while (cursor.getTime() <= last.getTime() && guard < maxWeeks) {
      guard += 1;
      const key = utcDateKey(cursor);
      const end = new Date(cursor.getTime());
      end.setUTCDate(end.getUTCDate() + 6);
      const bucket: VolumeBucket = {
        key,
        label: `${cursor.getUTCDate()} ${formatMonthShortLocal(cursor)}`,
        fullLabel: `Semana del ${cursor.getUTCDate()} ${formatMonthShortLocal(cursor)} ${cursor.getUTCFullYear()}`,
        startDate: key,
        endDate: utcDateKey(end),
        distanceM: 0,
        elevationGainM: 0,
        movingTimeS: 0,
        rtss: 0,
        count: 0,
      };
      buckets.set(key, bucket);
      ordered.push(bucket);
      cursor = new Date(cursor.getTime());
      cursor.setUTCDate(cursor.getUTCDate() + 7);
    }
  } else {
    const startDate = parseUtcDateKey(from);
    const endDate = parseUtcDateKey(to);
    let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
    const last = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1));
    const maxMonths = 480;
    let guard = 0;
    while (cursor.getTime() <= last.getTime() && guard < maxMonths) {
      guard += 1;
      const key = utcDateKey(cursor);
      const end = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
      const bucket: VolumeBucket = {
        key,
        label: `${formatMonthShortLocal(cursor)} ${String(cursor.getUTCFullYear()).slice(-2)}`,
        fullLabel: `${formatMonthShortLocal(cursor)} ${cursor.getUTCFullYear()}`,
        startDate: key,
        endDate: utcDateKey(end),
        distanceM: 0,
        elevationGainM: 0,
        movingTimeS: 0,
        rtss: 0,
        count: 0,
      };
      buckets.set(key, bucket);
      ordered.push(bucket);
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    }
  }

  for (const activity of activities) {
    const started = new Date(activity.started_at);
    if (!Number.isFinite(started.getTime())) continue;
    const key =
      mode === "week"
        ? utcDateKey(startOfUtcWeek(started))
        : `${started.getUTCFullYear()}-${String(started.getUTCMonth() + 1).padStart(2, "0")}-01`;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.distanceM += activity.distance_m;
    bucket.elevationGainM += activity.elevation_gain_m;
    bucket.movingTimeS += activity.moving_time_s;
    bucket.rtss += activity.rtss ?? 0;
    bucket.count += 1;
  }

  return ordered;
}

const MONTHS_ES_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

function formatMonthShortLocal(date: Date): string {
  return MONTHS_ES_SHORT[date.getUTCMonth()] ?? "";
}

/* -------------------------------------------------------------------------- */
/* Calendario de constancia                                                   */
/* -------------------------------------------------------------------------- */

export function calendarWindow(
  endKey: string,
  weeks: number,
): { startKey: string; endKey: string; weeks: number; startMondayKey: string } {
  const safeWeeks = Math.max(1, Math.floor(weeks));
  const endDate = parseUtcDateKey(endKey);
  const endMonday = startOfUtcWeek(endDate);
  const startMonday = new Date(endMonday.getTime());
  startMonday.setUTCDate(startMonday.getUTCDate() - (safeWeeks - 1) * 7);
  return {
    startKey: utcDateKey(startMonday),
    endKey: endKey,
    weeks: safeWeeks,
    startMondayKey: utcDateKey(startMonday),
  };
}

export interface CalendarDay {
  km: number;
  count: number;
}

export function buildCalendarDayMap(
  activities: Array<{ started_at?: string; startedAt?: string; distance_m?: number; distanceM?: number }>,
): Map<string, CalendarDay> {
  const map = new Map<string, CalendarDay>();
  for (const activity of activities) {
    const iso = activity.startedAt ?? activity.started_at;
    if (!iso) continue;
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) continue;
    const key = utcDateKey(date);
    const distanceM = activity.distanceM ?? activity.distance_m ?? 0;
    const current = map.get(key) ?? { km: 0, count: 0 };
    map.set(key, { km: current.km + distanceM / 1000, count: current.count + 1 });
  }
  return map;
}

export interface CalendarStats {
  activeDays: number;
  totalKm: number;
  currentStreak: number;
  longestStreak: number;
  activities: number;
}

/**
 * Estadísticas de constancia en la ventana [startKey, endKey].
 * La racha actual cuenta hasta hoy o hasta ayer si hoy aún no hay actividad.
 */
export function calendarStats(
  dayMap: Map<string, CalendarDay>,
  startKey: string,
  endKey: string,
): CalendarStats {
  let activeDays = 0;
  let totalKm = 0;
  let activities = 0;
  let longestStreak = 0;
  let running = 0;
  let cursor = startKey;
  let guard = 0;
  while (cursor <= endKey && guard < 4000) {
    guard += 1;
    const day = dayMap.get(cursor);
    if (day && day.count > 0) {
      activeDays += 1;
      totalKm += day.km;
      activities += day.count;
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
    cursor = addUtcDays(cursor, 1);
  }

  let currentStreak = 0;
  let streakCursor = endKey;
  if (!dayMap.has(streakCursor) || (dayMap.get(streakCursor)?.count ?? 0) === 0) {
    streakCursor = addUtcDays(streakCursor, -1);
  }
  let streakGuard = 0;
  while (streakCursor >= startKey && streakGuard < 4000) {
    streakGuard += 1;
    const day = dayMap.get(streakCursor);
    if (!day || day.count === 0) break;
    currentStreak += 1;
    streakCursor = addUtcDays(streakCursor, -1);
  }

  return { activeDays, totalKm, currentStreak, longestStreak, activities };
}
