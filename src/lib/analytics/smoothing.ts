import type { RawStreamPoint } from "@/lib/analytics/types";
import {
  cumulativeGpsDistance,
  isValidLatLon,
  MAX_RUNNING_SPEED_MS,
} from "@/lib/analytics/geo";
import { clamp, median } from "@/lib/analytics/math";

/* -------------------------------------------------------------------------- */
/* Normalización de entrada                                                   */
/* -------------------------------------------------------------------------- */

export interface NormalizedRawStream {
  t: number[];
  lat: (number | null)[];
  lon: (number | null)[];
  distRaw: (number | null)[];
  alt: (number | null)[];
  hr: (number | null)[];
  cad: (number | null)[];
  pwr: (number | null)[];
  speed: (number | null)[];
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Ordena por tiempo, hace `t` relativo al primer punto y sanea cada columna.
 * Es estable ante timestamps repetidos.
 */
export function normalizeRawPoints(points: RawStreamPoint[]): NormalizedRawStream {
  const indexed = points
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => Number.isFinite(point?.t));

  indexed.sort((a, b) => a.point.t - b.point.t || a.index - b.index);

  const empty: NormalizedRawStream = {
    t: [],
    lat: [],
    lon: [],
    distRaw: [],
    alt: [],
    hr: [],
    cad: [],
    pwr: [],
    speed: [],
  };
  if (indexed.length === 0) return empty;

  const t0 = indexed[0].point.t;
  const out: NormalizedRawStream = {
    t: [],
    lat: [],
    lon: [],
    distRaw: [],
    alt: [],
    hr: [],
    cad: [],
    pwr: [],
    speed: [],
  };

  for (const { point } of indexed) {
    out.t.push(Math.max(0, point.t - t0));

    const hasGps = isValidLatLon(point.lat, point.lon);
    out.lat.push(hasGps ? (point.lat as number) : null);
    out.lon.push(hasGps ? (point.lon as number) : null);

    const d = finiteOrNull(point.dist);
    out.distRaw.push(d !== null && d >= 0 ? d : null);
    out.alt.push(finiteOrNull(point.alt));
    const hr = finiteOrNull(point.hr);
    out.hr.push(hr !== null && hr > 0 ? hr : null);
    const cad = finiteOrNull(point.cad);
    out.cad.push(cad !== null && cad >= 0 ? cad : null);
    const pwr = finiteOrNull(point.pwr);
    out.pwr.push(pwr !== null && pwr >= 0 ? pwr : null);
    out.speed.push(finiteOrNull(point.speed));
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* Distancia                                                                  */
/* -------------------------------------------------------------------------- */

export interface DistanceSeries {
  /** Distancia acumulada en metros (no decreciente). */
  dist: number[];
  usedDeviceDistance: boolean;
  gpsCumulative: number[];
  gpsSegmentMeters: number[];
}

/**
 * Construye la distancia acumulada. Si el dispositivo proporciona `dist`
 * (FIT/Strava) se usa como fuente principal, rellenando huecos con GPS.
 * Si falta, se cae a Haversine ignorando saltos > maxSpeedMs.
 */
export function buildDistanceSeries(
  t: number[],
  lat: (number | null)[],
  lon: (number | null)[],
  distRaw: (number | null)[],
  maxSpeedMs: number = MAX_RUNNING_SPEED_MS,
): DistanceSeries {
  const n = t.length;
  if (n === 0) {
    return { dist: [], usedDeviceDistance: false, gpsCumulative: [], gpsSegmentMeters: [] };
  }

  const gps = cumulativeGpsDistance(t, lat, lon, maxSpeedMs);

  let firstDevice: number | null = null;
  let validCount = 0;
  let lastNormalized = 0;
  const normalized: (number | null)[] = new Array<number | null>(n).fill(null);

  for (let i = 0; i < n; i += 1) {
    const raw = distRaw[i];
    if (raw === null || !Number.isFinite(raw) || raw < 0) continue;
    if (firstDevice === null) firstDevice = raw;
    const value = Math.max(0, raw - firstDevice);
    normalized[i] = value;
    lastNormalized = value;
    validCount += 1;
  }

  const useDevice = validCount >= 2 && lastNormalized > 0;
  if (!useDevice) {
    return {
      dist: gps.cumulative.map((value) => Math.max(0, value)),
      usedDeviceDistance: false,
      gpsCumulative: gps.cumulative,
      gpsSegmentMeters: gps.segmentMeters,
    };
  }

  const dist = new Array<number>(n).fill(0);
  let lastValidIndex = 0;
  let lastValidValue = 0;

  for (let i = 1; i < n; i += 1) {
    const deviceValue = normalized[i];
    if (deviceValue !== null) {
      const increment = Math.max(0, deviceValue - lastValidValue);
      dist[i] = dist[lastValidIndex] + increment;
      lastValidIndex = i;
      lastValidValue = Math.max(lastValidValue, deviceValue);
    } else {
      const gpsIncrement = gps.cumulative[i] - gps.cumulative[lastValidIndex];
      dist[i] = dist[lastValidIndex] + Math.max(0, gpsIncrement);
    }
    if (dist[i] < dist[i - 1]) dist[i] = dist[i - 1];
  }

  return {
    dist,
    usedDeviceDistance: true,
    gpsCumulative: gps.cumulative,
    gpsSegmentMeters: gps.segmentMeters,
  };
}

/* -------------------------------------------------------------------------- */
/* Velocidad y movimiento                                                     */
/* -------------------------------------------------------------------------- */

function medianPositiveDelta(t: number[]): number {
  const deltas: number[] = [];
  for (let i = 1; i < t.length; i += 1) {
    const dt = t[i] - t[i - 1];
    if (dt > 0) deltas.push(dt);
  }
  return median(deltas) ?? 1;
}

/**
 * Velocidad (m/s) suavizada con media móvil centrada en el tiempo sobre las
 * velocidades de segmento. Los segmentos con velocidad > maxSpeedMs se tratan
 * como saltos GPS (velocidad 0).
 */
export function computeVelocitySeries(
  t: number[],
  dist: number[],
  maxSpeedMs: number = MAX_RUNNING_SPEED_MS,
): number[] {
  const n = t.length;
  const vel = new Array<number>(n).fill(0);
  if (n < 2) return vel;

  const mid = new Array<number>(n).fill(0);
  const segSpeed = new Array<number>(n).fill(0);
  const segDt = new Array<number>(n).fill(0);

  for (let j = 1; j < n; j += 1) {
    const dt = t[j] - t[j - 1];
    mid[j] = (t[j] + t[j - 1]) / 2;
    if (dt <= 0) continue;
    const inc = dist[j] - dist[j - 1];
    if (inc < 0) continue;
    const speed = inc / dt;
    if (speed <= maxSpeedMs + 1e-9) {
      segSpeed[j] = speed;
      segDt[j] = dt;
    }
  }

  // Prefijos: pref[k] = suma de segmentos con índice j en [1, k-1].
  const prefW = new Array<number>(n + 1).fill(0);
  const prefT = new Array<number>(n + 1).fill(0);
  for (let k = 2; k <= n; k += 1) {
    prefW[k] = prefW[k - 1] + segSpeed[k - 1] * segDt[k - 1];
    prefT[k] = prefT[k - 1] + segDt[k - 1];
  }

  const halfWindow = clamp(Math.max(2.5, medianPositiveDelta(t) * 0.75), 2, 8);
  let lo = 1;
  let hi = 1;

  for (let i = 0; i < n; i += 1) {
    const start = t[i] - halfWindow;
    const end = t[i] + halfWindow;
    while (lo < n && mid[lo] < start) lo += 1;
    if (hi < lo) hi = lo;
    while (hi < n && mid[hi] <= end) hi += 1;

    const weight = prefW[hi] - prefW[lo];
    const time = prefT[hi] - prefT[lo];
    vel[i] = time > 0 ? Math.max(0, weight / time) : 0;
  }

  return vel;
}

/** Pesos temporales por muestra (regla del trapecio). Suman t[n-1] - t[0]. */
export function computeTimeWeights(t: number[]): number[] {
  const n = t.length;
  const weights = new Array<number>(n).fill(0);
  if (n < 2) return weights;
  weights[0] = Math.max(0, t[1] - t[0]) / 2;
  weights[n - 1] = Math.max(0, t[n - 1] - t[n - 2]) / 2;
  for (let i = 1; i < n - 1; i += 1) {
    weights[i] = Math.max(0, t[i + 1] - t[i - 1]) / 2;
  }
  return weights;
}

/** Tiempo en movimiento (s): suma de pesos de muestras con vel >= umbral. */
export function computeMovingTime(
  moving: ArrayLike<boolean>,
  dtWeightS: ArrayLike<number>,
): number {
  let total = 0;
  const n = Math.min(moving.length, dtWeightS.length);
  for (let i = 0; i < n; i += 1) {
    if (moving[i] && dtWeightS[i] > 0) total += dtWeightS[i];
  }
  return total;
}

/* -------------------------------------------------------------------------- */
/* Elevación                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Media móvil centrada (ventana impar) que ignora huecos. Con ventana 1
 * devuelve una copia. Si no hay ningún valor válido en la ventana, `null`.
 */
export function smoothCentered(
  values: (number | null)[],
  windowSize: number,
): (number | null)[] {
  const n = values.length;
  let w = Math.max(1, Math.round(Number.isFinite(windowSize) ? windowSize : 1));
  if (w % 2 === 0) w += 1;
  const half = Math.floor(w / 2);
  const result = new Array<number | null>(n).fill(null);

  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    let count = 0;
    const from = Math.max(0, i - half);
    const to = Math.min(n - 1, i + half);
    for (let j = from; j <= to; j += 1) {
      const value = values[j];
      if (value !== null && Number.isFinite(value)) {
        sum += value;
        count += 1;
      }
    }
    if (count > 0) result[i] = sum / count;
  }

  return result;
}

export interface ElevationGainLoss {
  gainM: number;
  lossM: number;
  cumulativeGainM: number[];
  cumulativeLossM: number[];
}

/**
 * D+ / D- con histéresis: solo se confirma un cambio cuando la elevación se
 * aleja del último extremo confirmado al menos `hysteresisM`. Con `0` se
 * acumula cualquier variación (comportamiento sin filtro).
 */
export function elevationGainLossHysteresis(
  elevations: (number | null)[],
  hysteresisM: number,
): ElevationGainLoss {
  const n = elevations.length;
  const cumulativeGainM = new Array<number>(n).fill(0);
  const cumulativeLossM = new Array<number>(n).fill(0);
  const h = Math.max(0, Number.isFinite(hysteresisM) ? hysteresisM : 0);

  let reference: number | null = null;
  let gain = 0;
  let loss = 0;

  for (let i = 0; i < n; i += 1) {
    const value = elevations[i];
    if (value !== null && Number.isFinite(value)) {
      if (reference === null) {
        reference = value;
      } else {
        const diff = value - reference;
        if (h <= 0) {
          if (diff > 0) gain += diff;
          else if (diff < 0) loss += -diff;
          reference = value;
        } else if (diff >= h - 1e-9) {
          gain += diff;
          reference = value;
        } else if (diff <= -h + 1e-9) {
          loss += -diff;
          reference = value;
        }
      }
    }
    cumulativeGainM[i] = gain;
    cumulativeLossM[i] = loss;
  }

  return { gainM: gain, lossM: loss, cumulativeGainM, cumulativeLossM };
}
