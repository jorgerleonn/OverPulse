import { clamp, lerp, lowerBound } from "@/lib/analytics/math";

/** Coste energético en llano de la curva de Minetti (J·kg⁻¹·m⁻¹). */
export const MINETTI_FLAT_COST = 3.6;
/** Rango de pendiente validado para la ecuación de Minetti (decimal). */
export const MINETTI_GRADE_LIMIT = 0.45;
/** Clamp por defecto de la pendiente mostrada/coloreada (30 %). */
export const DEFAULT_GRADE_CLAMP = 0.3;
/** Ventana mínima de distancia para calcular una pendiente con sentido. */
const MIN_HORIZONTAL_M = 0.5;

/**
 * Coste energético de correr a una pendiente `i` (decimal, 0.05 = +5 %).
 * Ecuación polinómica de Minetti et al. (2002), válida en [-0.45, +0.45].
 */
export function minettiCost(grade: number): number {
  const i = clamp(grade, -MINETTI_GRADE_LIMIT, MINETTI_GRADE_LIMIT);
  return (
    155.4 * i ** 5 -
    30.4 * i ** 4 -
    43.3 * i ** 3 +
    46.3 * i ** 2 +
    19.5 * i +
    MINETTI_FLAT_COST
  );
}

/**
 * Factor de coste relativo al llano: Cr(i) / Cr(0).
 * > 1 en subida (ritmo equivalente más lento), < 1 en bajada suave.
 */
export function minettiGapFactor(grade: number): number {
  return minettiCost(grade) / MINETTI_FLAT_COST;
}

/**
 * Ritmo equivalente en llano (GAP, s/km) para una velocidad real y pendiente.
 * `gapPace = 1000 / (vel / factor) = 1000 * factor / vel`.
 */
export function gapPaceFromSpeed(speedMs: number, grade: number): number | null {
  if (!Number.isFinite(speedMs) || speedMs <= 0) return null;
  const gapSpeed = speedMs / minettiGapFactor(grade);
  if (!Number.isFinite(gapSpeed) || gapSpeed <= 0) return null;
  return 1000 / gapSpeed;
}

/** Elevación (suavizada) interpolada a una distancia acumulada exacta. */
export function elevationAtDistance(
  dist: ArrayLike<number>,
  elevations: ArrayLike<number | null>,
  targetDistanceM: number,
): number | null {
  const n = Math.min(dist.length, elevations.length);
  if (n === 0) return null;
  if (targetDistanceM <= dist[0]) return elevations[0];
  if (targetDistanceM >= dist[n - 1]) return elevations[n - 1];

  const hi = lowerBound(dist, targetDistanceM);
  if (hi >= n) return elevations[n - 1];
  if (Math.abs(dist[hi] - targetDistanceM) < 1e-9) {
    return elevations[hi] ?? (hi > 0 ? elevations[hi - 1] : null);
  }
  const lo = Math.max(0, hi - 1);
  const a = elevations[lo];
  const b = elevations[hi];
  if (a === null && b === null) return null;
  if (a === null) return b;
  if (b === null) return a;
  const span = dist[hi] - dist[lo];
  if (span <= 0) return b;
  const t = clamp((targetDistanceM - dist[lo]) / span, 0, 1);
  return lerp(a, b, t);
}

export interface GradeSeries {
  /** Pendiente sin clamp de visualización (fracción), clamp ±0.45 para GAP. */
  gradeForGap: number[];
  /** Pendiente suavizada y limitada para color/leyenda (fracción). */
  gradeDisplay: number[];
}

/**
 * Pendiente sobre ventana móvil de distancia (nunca punto a punto a 1 Hz).
 * Para cada muestra `i` se compara la elevación suavizada actual con la
 * elevación interpolada a `dist[i] - windowM` (o al inicio si aún no hay
 * distancia suficiente). El resultado bruto se limita a ±0.45 para GAP y
 * a `displayClamp` para visualización.
 */
export function computeGradeSeries(
  dist: number[],
  altSmooth: (number | null)[],
  windowM: number,
  displayClamp: number = DEFAULT_GRADE_CLAMP,
): GradeSeries {
  const n = Math.min(dist.length, altSmooth.length);
  const gradeForGap = new Array<number>(n).fill(0);
  const gradeDisplay = new Array<number>(n).fill(0);
  const windowSize = Math.max(1, Number.isFinite(windowM) ? windowM : 30);
  const showClamp = clamp(
    Number.isFinite(displayClamp) ? displayClamp : DEFAULT_GRADE_CLAMP,
    0.01,
    MINETTI_GRADE_LIMIT,
  );

  for (let i = 0; i < n; i += 1) {
    const currentAlt = altSmooth[i];
    const currentDist = dist[i];
    if (currentAlt === null || currentDist - dist[0] < MIN_HORIZONTAL_M) continue;

    const target = currentDist - windowSize;
    let startDist: number;
    let startAlt: number | null;

    if (target <= dist[0]) {
      startDist = dist[0];
      startAlt = altSmooth[0];
    } else {
      startDist = target;
      startAlt = elevationAtDistance(dist, altSmooth, target);
    }

    if (startAlt === null) continue;
    const horizontal = currentDist - startDist;
    if (horizontal < MIN_HORIZONTAL_M) continue;

    const raw = (currentAlt - startAlt) / horizontal;
    gradeForGap[i] = clamp(raw, -MINETTI_GRADE_LIMIT, MINETTI_GRADE_LIMIT);
    gradeDisplay[i] = clamp(raw, -showClamp, showClamp);
  }

  return { gradeForGap, gradeDisplay };
}

/**
 * Velocidad equivalente en llano (GAP, m/s) y ritmo GAP (s/km) por muestra.
 * Las muestras no móviles tienen velocidad GAP 0 y ritmo `null`.
 */
export function computeGapSeries(
  velocity: number[],
  gradeForGap: number[],
  moving: boolean[],
): { gapSpeed: number[]; gapPace: (number | null)[] } {
  const n = Math.min(velocity.length, gradeForGap.length, moving.length);
  const gapSpeed = new Array<number>(n).fill(0);
  const gapPace = new Array<number | null>(n).fill(null);

  for (let i = 0; i < n; i += 1) {
    if (!moving[i] || velocity[i] <= 0) continue;
    const equivalent = velocity[i] / minettiGapFactor(gradeForGap[i]);
    if (!Number.isFinite(equivalent) || equivalent <= 0) continue;
    gapSpeed[i] = equivalent;
    gapPace[i] = 1000 / equivalent;
  }

  return { gapSpeed, gapPace };
}
