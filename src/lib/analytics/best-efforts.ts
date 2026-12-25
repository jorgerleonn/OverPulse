import { clamp, lerp, lowerBound } from "@/lib/analytics/math";
import type { BestEffort, BestEffortKey } from "@/lib/analytics/types";

export interface BestEffortDefinition {
  key: BestEffortKey;
  label: string;
  distanceM: number;
}

export const BEST_EFFORT_DEFINITIONS: readonly BestEffortDefinition[] = [
  { key: "400m", label: "400 m", distanceM: 400 },
  { key: "1k", label: "1 km", distanceM: 1000 },
  { key: "1mi", label: "1 milla", distanceM: 1609.344 },
  { key: "5k", label: "5 km", distanceM: 5000 },
  { key: "10k", label: "10 km", distanceM: 10000 },
  { key: "half", label: "Media maratón", distanceM: 21097.5 },
  { key: "marathon", label: "Maratón", distanceM: 42195 },
];

const EPS = 1e-6;
/** Diferencia mínima (s) para considerar que una ventana mejora a la mejor. */
const IMPROVEMENT_EPS = 1e-7;

/** Tiempo interpolado (s) a una distancia acumulada exacta. */
export function timeAtDistance(
  dist: ArrayLike<number>,
  t: ArrayLike<number>,
  targetDistanceM: number,
): number | null {
  const n = Math.min(dist.length, t.length);
  if (n === 0) return null;
  if (targetDistanceM <= dist[0]) return t[0];
  if (targetDistanceM >= dist[n - 1]) return t[n - 1];

  const hi = lowerBound(dist, targetDistanceM);
  if (hi <= 0) return t[0];
  if (hi >= n) return t[n - 1];
  if (Math.abs(dist[hi] - targetDistanceM) < 1e-9) return t[hi];

  const lo = hi - 1;
  const span = dist[hi] - dist[lo];
  if (span <= 0) return t[hi];
  const frac = clamp((targetDistanceM - dist[lo]) / span, 0, 1);
  return lerp(t[lo], t[hi], frac);
}

/**
 * Mejor esfuerzo para una distancia objetivo mediante ventana deslizante.
 *
 * El mínimo de `T(s + D) - T(s)` en una curva pieza-lineal se alcanza cuando
 * un extremo de la ventana coincide con una muestra o cuando el otro extremo
 * cae en una muestra. Por eso se evalúan ambos casos para cada muestra:
 *  - inicio en `dist[i]`, fin en `dist[i] + D` (fin interpolado)
 *  - fin en `dist[i]`, inicio en `dist[i] - D` (inicio interpolado)
 */
function bestEffortForDistance(
  dist: ArrayLike<number>,
  t: ArrayLike<number>,
  definition: BestEffortDefinition,
): BestEffort | null {
  const n = Math.min(dist.length, t.length);
  if (n < 2) return null;
  const target = definition.distanceM;
  const total = dist[n - 1] - dist[0];
  if (!(total + EPS >= target)) return null;

  let bestDuration = Infinity;
  let bestStart = 0;
  let bestEnd = target;

  for (let i = 0; i < n; i += 1) {
    // Caso A: inicio exacto en la muestra i, fin interpolado.
    if (dist[i] + target <= dist[n - 1] + EPS) {
      const endDistance = Math.min(dist[n - 1], dist[i] + target);
      const endTime = timeAtDistance(dist, t, endDistance);
      if (endTime !== null) {
        const duration = endTime - t[i];
        if (duration >= 0 && duration < bestDuration - IMPROVEMENT_EPS) {
          bestDuration = duration;
          bestStart = dist[i];
          bestEnd = endDistance;
        }
      }
    }

    // Caso B: fin exacto en la muestra i, inicio interpolado.
    if (dist[i] - target >= dist[0] - EPS) {
      const startDistance = Math.max(dist[0], dist[i] - target);
      const startTime = timeAtDistance(dist, t, startDistance);
      if (startTime !== null) {
        const duration = t[i] - startTime;
        if (duration >= 0 && duration < bestDuration - IMPROVEMENT_EPS) {
          bestDuration = duration;
          bestStart = startDistance;
          bestEnd = dist[i];
        }
      }
    }
  }

  if (!Number.isFinite(bestDuration)) return null;

  return {
    key: definition.key,
    label: definition.label,
    distanceM: target,
    durationS: bestDuration,
    paceSPerKm: bestDuration / (target / 1000),
    startDistanceM: bestStart - dist[0],
    endDistanceM: bestEnd - dist[0],
  };
}

/**
 * Calcula todos los best efforts disponibles (400 m → maratón). Las
 * distancias mayores que la actividad se omiten.
 */
export function computeBestEfforts(
  dist: ArrayLike<number>,
  t: ArrayLike<number>,
): BestEffort[] {
  const efforts: BestEffort[] = [];
  for (const definition of BEST_EFFORT_DEFINITIONS) {
    const effort = bestEffortForDistance(dist, t, definition);
    if (effort) efforts.push(effort);
  }
  return efforts;
}
