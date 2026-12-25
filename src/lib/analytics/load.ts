import {
  addUtcDays,
  clamp,
  diffUtcDays,
  toUtcDateKey,
} from "@/lib/analytics/math";

/* -------------------------------------------------------------------------- */
/* TRIMP exponencial (Banister)                                               */
/* -------------------------------------------------------------------------- */

/**
 * TRIMP exponencial de Banister a partir de la FC media y el tiempo en
 * movimiento. `HRr = (FC - reposo) / (FCmáx - reposo)`, limitado a [0, 1.2].
 * Devuelve `null` si no hay FC válida o no hay tiempo en movimiento.
 */
export function computeTrimp(
  avgHr: number | null,
  movingTimeS: number,
  maxHr: number,
  restHr: number,
): number | null {
  if (avgHr === null || !Number.isFinite(avgHr) || avgHr <= 0) return null;
  if (!(movingTimeS > 0) || !(maxHr > restHr)) return null;
  const hrr = clamp((avgHr - restHr) / (maxHr - restHr), 0, 1.2);
  const minutes = movingTimeS / 60;
  return minutes * hrr * 0.64 * Math.exp(1.92 * hrr);
}

/* -------------------------------------------------------------------------- */
/* rTSS estimado vía GAP / umbral                                             */
/* -------------------------------------------------------------------------- */

/**
 * Running Training Stress Score estimado: `rTSS = horas · IF² · 100`, con
 * `IF = velocidad GAP media / velocidad umbral`. 1 hora al ritmo umbral = 100.
 */
export function computeRtss(
  avgGapSpeedMs: number | null,
  movingTimeS: number,
  thresholdPaceSPerKm: number,
): number {
  if (avgGapSpeedMs === null || !(avgGapSpeedMs > 0)) return 0;
  if (!(movingTimeS > 0) || !(thresholdPaceSPerKm > 0)) return 0;
  const thresholdSpeed = 1000 / thresholdPaceSPerKm;
  if (!(thresholdSpeed > 0)) return 0;
  const intensity = avgGapSpeedMs / thresholdSpeed;
  return (movingTimeS / 3600) * intensity * intensity * 100;
}

/* -------------------------------------------------------------------------- */
/* Aerobic decoupling (Pa:Hr)                                                 */
/* -------------------------------------------------------------------------- */

export interface DecouplingInput {
  t: number[];
  moving: boolean[];
  gapSpeed: number[];
  hr: (number | null)[];
  dtWeightS: number[];
}

export interface DecouplingSettings {
  maxHr: number;
  restHr: number;
}

/**
 * Aerobic decoupling (Pa:Hr, %): compara la eficiencia (distancia GAP por
 * latido) de la primera y la segunda mitad de la parte estable.
 *
 * - Se descarta el calentamiento (10 min o el 15 % inicial si es más corto).
 * - Solo cuentan muestras en movimiento, con FC dentro de la banda aeróbica
 *   (≥ 50 % de la reserva cardiaca y ≤ 95 % de FC máx).
 * - Se exige al menos 5 minutos de parte estable; si no, `null`.
 * - Un valor positivo indica deriva: la segunda mitad rinde menos por latido.
 */
export function computeAerobicDecoupling(
  input: DecouplingInput,
  settings: DecouplingSettings,
): number | null {
  const n = Math.min(
    input.t.length,
    input.moving.length,
    input.gapSpeed.length,
    input.hr.length,
    input.dtWeightS.length,
  );
  if (n < 2) return null;

  const elapsed = input.t[n - 1] - input.t[0];
  if (!(elapsed > 0)) return null;
  const warmupS = Math.min(600, elapsed * 0.15);
  const minHr = settings.restHr + 0.5 * (settings.maxHr - settings.restHr);
  const maxHr = settings.maxHr * 0.95;

  let totalWeight = 0;
  for (let i = 0; i < n; i += 1) {
    const weight = input.dtWeightS[i];
    const hr = input.hr[i];
    if (
      weight > 0 &&
      input.t[i] >= warmupS &&
      input.moving[i] &&
      input.gapSpeed[i] > 0 &&
      hr !== null &&
      hr >= minHr &&
      hr <= maxHr
    ) {
      totalWeight += weight;
    }
  }

  if (totalWeight < 300) return null;
  const half = totalWeight / 2;

  let cumulative = 0;
  let firstGapM = 0;
  let firstBeats = 0;
  let secondGapM = 0;
  let secondBeats = 0;

  const addFirst = (weight: number, gapSpeed: number, hr: number) => {
    firstGapM += gapSpeed * weight;
    firstBeats += hr * weight;
  };
  const addSecond = (weight: number, gapSpeed: number, hr: number) => {
    secondGapM += gapSpeed * weight;
    secondBeats += hr * weight;
  };

  for (let i = 0; i < n; i += 1) {
    const weight = input.dtWeightS[i];
    const hr = input.hr[i];
    if (
      !(weight > 0) ||
      input.t[i] < warmupS ||
      !input.moving[i] ||
      !(input.gapSpeed[i] > 0) ||
      hr === null ||
      hr < minHr ||
      hr > maxHr
    ) {
      continue;
    }

    const gapSpeed = input.gapSpeed[i];
    if (cumulative + weight <= half) {
      addFirst(weight, gapSpeed, hr);
    } else if (cumulative >= half) {
      addSecond(weight, gapSpeed, hr);
    } else {
      const firstPart = half - cumulative;
      const secondPart = weight - firstPart;
      addFirst(firstPart, gapSpeed, hr);
      addSecond(secondPart, gapSpeed, hr);
    }
    cumulative += weight;
  }

  if (!(firstBeats > 0) || !(secondBeats > 0)) return null;
  const firstEfficiency = firstGapM / firstBeats;
  const secondEfficiency = secondGapM / secondBeats;
  if (!(firstEfficiency > 0)) return null;

  return ((firstEfficiency - secondEfficiency) / firstEfficiency) * 100;
}

/* -------------------------------------------------------------------------- */
/* Fitness / Fatigue / Form (CTL, ATL, TSB)                                   */
/* -------------------------------------------------------------------------- */

export interface DailyLoad {
  /** Fecha local del entrenamiento (`YYYY-MM-DD` o ISO). */
  date: string;
  /** Carga del día (normalmente rTSS). */
  load: number;
}

export interface FitnessPoint {
  date: string;
  load: number;
  /** Chronic Training Load: EWMA de 42 días. */
  ctl: number;
  /** Acute Training Load: EWMA de 7 días. */
  atl: number;
  /** Training Stress Balance: CTL - ATL. */
  tsb: number;
}

export interface FitnessOptions {
  startDate?: string;
  endDate?: string;
  ctlDays?: number;
  atlDays?: number;
  /** Límite de seguridad de días a generar (por defecto ~10 años). */
  maxDays?: number;
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDateKey(value: string): string {
  if (!value) return "";
  if (DATE_KEY.test(value)) return value;
  return toUtcDateKey(value);
}

/**
 * Serie diaria de carga y forma con Banister simplificado:
 *   CTL_t = CTL_{t-1} + (load_t - CTL_{t-1}) / 42
 *   ATL_t = ATL_{t-1} + (load_t - ATL_{t-1}) / 7
 *   TSB_t = CTL_t - ATL_t
 * Las cargas de un mismo día se suman. Se rellenan con 0 los días sin
 * entrenamiento entre `startDate` y `endDate` (por defecto, primer y último
 * día con carga).
 */
export function computeFitnessSeries(
  dailyLoads: DailyLoad[],
  options: FitnessOptions = {},
): FitnessPoint[] {
  const loadsByDate = new Map<string, number>();
  for (const item of dailyLoads) {
    const key = normalizeDateKey(item.date);
    if (!key || !Number.isFinite(item.load) || item.load <= 0) continue;
    loadsByDate.set(key, (loadsByDate.get(key) ?? 0) + item.load);
  }

  const sortedKeys = Array.from(loadsByDate.keys()).sort();
  let start = normalizeDateKey(options.startDate ?? "") || sortedKeys[0] || "";
  const end = normalizeDateKey(options.endDate ?? "") || sortedKeys[sortedKeys.length - 1] || "";
  if (!start || !end) return [];

  const maxDays = Math.max(1, Math.floor(options.maxDays ?? 3660));
  let days = diffUtcDays(start, end) + 1;
  if (days <= 0) return [];
  if (days > maxDays) {
    start = addUtcDays(end, -(maxDays - 1));
    days = maxDays;
  }

  const ctlDays = options.ctlDays && options.ctlDays > 0 ? options.ctlDays : 42;
  const atlDays = options.atlDays && options.atlDays > 0 ? options.atlDays : 7;

  const series: FitnessPoint[] = [];
  let ctl = 0;
  let atl = 0;
  let date = start;

  for (let i = 0; i < days; i += 1) {
    const load = loadsByDate.get(date) ?? 0;
    ctl += (load - ctl) / ctlDays;
    atl += (load - atl) / atlDays;
    series.push({ date, load, ctl, atl, tsb: ctl - atl });
    date = addUtcDays(date, 1);
  }

  return series;
}

/** Forma cualitativa a partir del TSB (solo etiqueta de UI). */
export function formLabel(tsb: number): { label: string; tone: "fresh" | "neutral" | "load" } {
  if (tsb > 10) return { label: "Fresco", tone: "fresh" };
  if (tsb < -10) return { label: "Cargado", tone: "load" };
  return { label: "Neutro", tone: "neutral" };
}
