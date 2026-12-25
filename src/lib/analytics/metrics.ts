import { computeBestEfforts } from "@/lib/analytics/best-efforts";
import { computeGapSeries, computeGradeSeries } from "@/lib/analytics/grade";
import { computeAerobicDecoupling, computeRtss, computeTrimp } from "@/lib/analytics/load";
import { roundNullable, roundTo } from "@/lib/analytics/math";
import {
  buildDistanceSeries,
  computeMovingTime,
  computeTimeWeights,
  computeVelocitySeries,
  elevationGainLossHysteresis,
  normalizeRawPoints,
  smoothCentered,
} from "@/lib/analytics/smoothing";
import { computeSplits, KM, MILE } from "@/lib/analytics/splits";
import type {
  ActivityMetrics,
  ActivitySummaryMetrics,
  AnalyticsSettings,
  ComputedStreams,
  RawStreamPoint,
  StreamColumns,
} from "@/lib/analytics/types";
import {
  computeGradeDistribution,
  computeZoneSummary,
  emptyZoneSummary,
  GRADE_BUCKET_DEFINITIONS,
} from "@/lib/analytics/zones";
import { resolveEngineSettings } from "@/lib/settings";

const MAX_RUNNING_SPEED_MS = 12;

function weightedAverage(
  values: ArrayLike<number | null>,
  weights: ArrayLike<number>,
  mask?: ArrayLike<boolean>,
): number | null {
  const n = Math.min(values.length, weights.length, mask ? mask.length : values.length);
  let sum = 0;
  let totalWeight = 0;
  for (let i = 0; i < n; i += 1) {
    const value = values[i];
    const weight = weights[i];
    if (value === null || !Number.isFinite(value) || !(weight > 0)) continue;
    if (mask && !mask[i]) continue;
    sum += value * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? sum / totalWeight : null;
}

function maxValid(values: ArrayLike<number | null>): number | null {
  let max: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value === null || !Number.isFinite(value)) continue;
    if (max === null || value > max) max = value;
  }
  return max;
}

function minMaxValid(values: ArrayLike<number | null>): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value === null || !Number.isFinite(value)) continue;
    if (min === null || value < min) min = value;
    if (max === null || value > max) max = value;
  }
  return { min, max };
}

function emptyColumns(): StreamColumns {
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

function emptyMetrics(settings: AnalyticsSettings): ActivityMetrics {
  const summary: ActivitySummaryMetrics = {
    elapsedTimeS: 0,
    movingTimeS: 0,
    distanceM: 0,
    elevationGainM: 0,
    elevationLossM: 0,
    minElevM: null,
    maxElevM: null,
    avgPaceSPerKm: null,
    avgGapSPerKm: null,
    avgSpeedMs: null,
    avgGapSpeedMs: null,
    avgHr: null,
    maxHr: null,
    avgCadence: null,
    avgPower: null,
    avgStrideM: null,
    trimp: null,
    rtss: 0,
    aerobicDecouplingPct: null,
  };

  const streams: ComputedStreams = {
    columns: emptyColumns(),
    gradeRaw: [],
    gapSpeed: [],
    moving: [],
    dtWeightS: [],
    cumulativeGainM: [],
    cumulativeLossM: [],
  };

  return {
    streams,
    summary,
    splits: [],
    bestEfforts: [],
    zones: emptyZoneSummary(settings),
    gradeDistribution: GRADE_BUCKET_DEFINITIONS.map((definition) => ({
      key: definition.key,
      label: definition.label,
      minPct: definition.minPct,
      maxPct: definition.maxPct,
      seconds: 0,
      distanceM: 0,
      timePct: 0,
      distancePct: 0,
    })),
  };
}

/** Redondeo compacto de columnas para persistir en JSONB. */
function compactColumns(
  t: number[],
  lat: (number | null)[],
  lon: (number | null)[],
  dist: number[],
  alt: (number | null)[],
  altSmooth: (number | null)[],
  velocity: number[],
  gradeDisplay: number[],
  gapPace: (number | null)[],
  hr: (number | null)[],
  cad: (number | null)[],
  pwr: (number | null)[],
): StreamColumns {
  const n = t.length;
  const out: StreamColumns = emptyColumns();
  for (let i = 0; i < n; i += 1) {
    out.t.push(roundTo(t[i], 2));
    out.lat.push(roundNullable(lat[i], 6));
    out.lon.push(roundNullable(lon[i], 6));
    out.dist.push(roundTo(dist[i], 1));
    out.alt.push(roundNullable(alt[i], 1));
    out.alt_smooth.push(roundNullable(altSmooth[i], 1));
    out.vel.push(roundTo(velocity[i], 2));
    out.grade.push(roundTo(gradeDisplay[i], 4));
    out.gap_pace.push(roundNullable(gapPace[i], 1));
    out.hr.push(roundNullable(hr[i], 1));
    out.cad.push(roundNullable(cad[i], 1));
    out.pwr.push(roundNullable(pwr[i], 0));
  }
  return out;
}

/**
 * Motor principal: a partir de los puntos crudos normalizados calcula el
 * stream completo, el resumen, splits, best efforts, zonas y distribución
 * de pendientes.
 *
 * Los ajustes se resuelven con `resolveEngineSettings`, por lo que es seguro
 * pasar objetos parciales (tests, importación antes de cargar preferencias).
 */
export function computeActivityMetrics(
  rawPoints: RawStreamPoint[],
  settingsInput?: Partial<AnalyticsSettings> | null,
): ActivityMetrics {
  const settings = resolveEngineSettings(settingsInput);
  const raw = normalizeRawPoints(rawPoints ?? []);
  const n = raw.t.length;
  if (n === 0) return emptyMetrics(settings);

  // 1. Distancia (dispositivo o Haversine con guarda de saltos).
  const distanceSeries = buildDistanceSeries(
    raw.t,
    raw.lat,
    raw.lon,
    raw.distRaw,
    MAX_RUNNING_SPEED_MS,
  );
  const dist = distanceSeries.dist;

  // 2. Velocidad suavizada, movimiento y pesos temporales.
  const velocity = computeVelocitySeries(raw.t, dist, MAX_RUNNING_SPEED_MS);
  const moving = velocity.map((value) => value >= settings.minMovingSpeedMs);
  const dtWeightS = computeTimeWeights(raw.t);
  const movingTimeS = computeMovingTime(moving, dtWeightS);
  const elapsedTimeS = Math.max(0, raw.t[n - 1] - raw.t[0]);

  // 3. Elevación: suavizado centrado + histéresis.
  const altSmooth = smoothCentered(raw.alt, settings.elevSmoothWindow);
  const gainLoss = elevationGainLossHysteresis(altSmooth, settings.elevHysteresisM);

  // 4. Pendiente por ventana de distancia + GAP Minetti.
  const grade = computeGradeSeries(
    dist,
    altSmooth,
    settings.gradeWindowM,
    settings.gradeClamp ?? 0.3,
  );
  const gap = computeGapSeries(velocity, grade.gradeForGap, moving);

  // 5. Resumen.
  const distanceM = Math.max(0, dist[n - 1]);
  const elevStats = minMaxValid(altSmooth);
  const rawElevStats = minMaxValid(raw.alt);
  const minElevM = elevStats.min ?? rawElevStats.min;
  const maxElevM = elevStats.max ?? rawElevStats.max;

  const movingWeights = dtWeightS;
  const avgHr =
    weightedAverage(raw.hr, movingWeights, moving) ?? weightedAverage(raw.hr, dtWeightS);
  const maxHr = maxValid(raw.hr);
  const avgCadence = weightedAverage(raw.cad, movingWeights, moving);
  const avgPower = weightedAverage(raw.pwr, movingWeights, moving);

  const avgSpeedMs = movingTimeS > 0 && distanceM > 0 ? distanceM / movingTimeS : null;
  const avgPaceSPerKm =
    movingTimeS > 0 && distanceM > 0 ? movingTimeS / (distanceM / 1000) : null;

  let gapDistanceM = 0;
  for (let i = 0; i < n; i += 1) {
    if (gap.gapSpeed[i] > 0 && dtWeightS[i] > 0) {
      gapDistanceM += gap.gapSpeed[i] * dtWeightS[i];
    }
  }
  const avgGapSpeedMs = movingTimeS > 0 && gapDistanceM > 0 ? gapDistanceM / movingTimeS : null;
  const avgGapSPerKm =
    avgGapSpeedMs !== null && avgGapSpeedMs > 0 ? 1000 / avgGapSpeedMs : null;

  const avgStrideM =
    avgCadence !== null && avgCadence > 0 && movingTimeS > 0 && distanceM > 0
      ? distanceM / ((avgCadence * movingTimeS) / 60)
      : null;

  const trimp = computeTrimp(avgHr, movingTimeS, settings.maxHr, settings.restHr);
  const rtss = computeRtss(avgGapSpeedMs, movingTimeS, settings.thresholdPaceSPerKm);
  const aerobicDecouplingPct = computeAerobicDecoupling(
    {
      t: raw.t,
      moving,
      gapSpeed: gap.gapSpeed,
      hr: raw.hr,
      dtWeightS,
    },
    { maxHr: settings.maxHr, restHr: settings.restHr },
  );

  const summary: ActivitySummaryMetrics = {
    elapsedTimeS: roundTo(elapsedTimeS, 1),
    movingTimeS: roundTo(movingTimeS, 1),
    distanceM: roundTo(distanceM, 1),
    elevationGainM: roundTo(gainLoss.gainM, 1),
    elevationLossM: roundTo(gainLoss.lossM, 1),
    minElevM: roundNullable(minElevM, 1),
    maxElevM: roundNullable(maxElevM, 1),
    avgPaceSPerKm: roundNullable(avgPaceSPerKm, 1),
    avgGapSPerKm: roundNullable(avgGapSPerKm, 1),
    avgSpeedMs: roundNullable(avgSpeedMs, 3),
    avgGapSpeedMs: roundNullable(avgGapSpeedMs, 3),
    avgHr: roundNullable(avgHr, 1),
    maxHr: roundNullable(maxHr, 1),
    avgCadence: roundNullable(avgCadence, 1),
    avgPower: roundNullable(avgPower, 1),
    avgStrideM: roundNullable(avgStrideM, 2),
    trimp: roundNullable(trimp, 1),
    rtss: roundTo(rtss, 1),
    aerobicDecouplingPct: roundNullable(aerobicDecouplingPct, 2),
  };

  // 6. Splits, best efforts, zonas y distribución de pendiente.
  const unitM = settings.units === "mi" ? MILE : KM;
  const splits = computeSplits(
    {
      t: raw.t,
      dist,
      moving,
      gapSpeed: gap.gapSpeed,
      hr: raw.hr,
      cad: raw.cad,
      pwr: raw.pwr,
      cumulativeGainM: gainLoss.cumulativeGainM,
      cumulativeLossM: gainLoss.cumulativeLossM,
    },
    unitM,
  );
  const bestEfforts = computeBestEfforts(dist, raw.t);
  const zones = computeZoneSummary(
    {
      moving,
      dtWeightS,
      hr: raw.hr,
      velocity,
      gapSpeed: gap.gapSpeed,
    },
    settings,
  );
  const gradeDistribution = computeGradeDistribution({
    grade: grade.gradeDisplay,
    moving,
    dtWeightS,
    velocity,
  });

  const streams: ComputedStreams = {
    columns: compactColumns(
      raw.t,
      raw.lat,
      raw.lon,
      dist,
      raw.alt,
      altSmooth,
      velocity,
      grade.gradeDisplay,
      gap.gapPace,
      raw.hr,
      raw.cad,
      raw.pwr,
    ),
    gradeRaw: grade.gradeForGap,
    gapSpeed: gap.gapSpeed,
    moving,
    dtWeightS,
    cumulativeGainM: gainLoss.cumulativeGainM,
    cumulativeLossM: gainLoss.cumulativeLossM,
  };

  return { streams, summary, splits, bestEfforts, zones, gradeDistribution };
}

/**
 * Recalcula métricas a partir de columnas ya compactadas (recalculado desde
 * ajustes). Usa `alt` cruda, no la pendiente/GAP previos.
 */
export function recalculationInputFromColumns(columns: StreamColumns): RawStreamPoint[] {
  const n = columns.t.length;
  const points: RawStreamPoint[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    points[i] = {
      t: columns.t[i],
      lat: columns.lat ? columns.lat[i] ?? null : null,
      lon: columns.lon ? columns.lon[i] ?? null : null,
      dist: columns.dist ? columns.dist[i] ?? null : null,
      alt: columns.alt ? columns.alt[i] ?? null : null,
      hr: columns.hr ? columns.hr[i] ?? null : null,
      cad: columns.cad ? columns.cad[i] ?? null : null,
      pwr: columns.pwr ? columns.pwr[i] ?? null : null,
    };
  }
  return points;
}

/** Atajo: recalcula métricas desde `points_json` y nuevos ajustes. */
export function recomputeFromColumns(
  columns: StreamColumns,
  settingsInput?: Partial<AnalyticsSettings> | null,
): ActivityMetrics {
  return computeActivityMetrics(recalculationInputFromColumns(columns), settingsInput);
}
