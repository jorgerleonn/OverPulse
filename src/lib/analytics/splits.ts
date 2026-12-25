import { lerp, lerpNullable } from "@/lib/analytics/math";
import type { Split } from "@/lib/analytics/types";

export const KM = 1000;
export const MILE = 1609.344;

export interface SplitsInput {
  t: number[];
  dist: number[];
  moving: boolean[];
  gapSpeed: number[];
  hr: (number | null)[];
  cad: (number | null)[];
  pwr: (number | null)[];
  cumulativeGainM: number[];
  cumulativeLossM: number[];
}

interface SplitAccumulator {
  startDistanceM: number;
  endDistanceM: number;
  elapsedTimeS: number;
  movingTimeS: number;
  gapDistanceM: number;
  elevGainM: number;
  elevLossM: number;
  hrSum: number;
  hrWeight: number;
  cadSum: number;
  cadWeight: number;
  pwrSum: number;
  pwrWeight: number;
  maxHr: number | null;
}

/**
 * Splits automáticos (1 km o 1 mi) interpolados exactamente por distancia
 * acumulada. Cada intervalo del stream se recorta en los límites de split y
 * se integran tiempo, tiempo en movimiento, distancia GAP, desnivel, FC,
 * cadencia y potencia. El último tramo parcial se incluye si ≥ `partialMinM`.
 */
export function computeSplits(
  input: SplitsInput,
  unitM: number = KM,
  partialMinM: number = 10,
): Split[] {
  const n = Math.min(
    input.t.length,
    input.dist.length,
    input.moving.length,
    input.gapSpeed.length,
    input.hr.length,
    input.cad.length,
    input.pwr.length,
    input.cumulativeGainM.length,
    input.cumulativeLossM.length,
  );
  if (n < 2 || !Number.isFinite(unitM) || unitM <= 0) return [];

  const origin = input.dist[0];
  const rel = input.dist.map((value) => Math.max(0, value - origin));
  const total = rel[n - 1] - rel[0];
  if (!(total > 0)) return [];

  const eps = 1e-6;
  const fullSplits = Math.floor(total / unitM + 1e-9);
  const remainder = total - fullSplits * unitM;
  const hasPartial = remainder >= partialMinM - 1e-9;
  const splitCount = fullSplits + (hasPartial ? 1 : 0);
  if (splitCount <= 0) return [];

  const coveredEnd = hasPartial ? total : fullSplits * unitM;

  const accs: SplitAccumulator[] = [];
  for (let k = 0; k < splitCount; k += 1) {
    const start = rel[0] + k * unitM;
    const end = rel[0] + Math.min((k + 1) * unitM, coveredEnd);
    accs.push({
      startDistanceM: start,
      endDistanceM: end,
      elapsedTimeS: 0,
      movingTimeS: 0,
      gapDistanceM: 0,
      elevGainM: 0,
      elevLossM: 0,
      hrSum: 0,
      hrWeight: 0,
      cadSum: 0,
      cadWeight: 0,
      pwrSum: 0,
      pwrWeight: 0,
      maxHr: null,
    });
  }

  for (let i = 1; i < n; i += 1) {
    const a = rel[i - 1];
    const b = rel[i];

    // Tramos sin avance de distancia (paradas, semáforos, saltos GPS
    // descartados): el tiempo transcurrido cuenta como tiempo total del split
    // donde ocurre la parada, pero nunca como tiempo en movimiento ni GAP.
    if (!(b > a + 1e-12)) {
      const gapDt = Math.max(0, input.t[i] - input.t[i - 1]);
      if (gapDt > 0 && a - rel[0] < coveredEnd - 1e-9) {
        let k = Math.ceil((a - rel[0]) / unitM - 1e-9) - 1;
        k = Math.min(splitCount - 1, Math.max(0, k));
        const gapMovingFrac =
          ((input.moving[i - 1] ? 1 : 0) + (input.moving[i] ? 1 : 0)) / 2;
        accs[k].elapsedTimeS += gapDt;
        accs[k].movingTimeS += gapDt * gapMovingFrac;
      }
      continue;
    }

    const segmentEnd = Math.min(b, coveredEnd);
    if (!(segmentEnd > a)) continue;
    const segDt = Math.max(0, input.t[i] - input.t[i - 1]);
    const span = b - a;
    const h0 = input.hr[i - 1];
    const h1 = input.hr[i];
    const c0 = input.cad[i - 1];
    const c1 = input.cad[i];
    const p0 = input.pwr[i - 1];
    const p1 = input.pwr[i];
    const g0 = input.gapSpeed[i - 1];
    const g1 = input.gapSpeed[i];
    const movingFrac = ((input.moving[i - 1] ? 1 : 0) + (input.moving[i] ? 1 : 0)) / 2;
    const dGain = input.cumulativeGainM[i] - input.cumulativeGainM[i - 1];
    const dLoss = input.cumulativeLossM[i] - input.cumulativeLossM[i - 1];

    let cursor = a;
    let guard = 0;
    while (cursor < segmentEnd - 1e-9 && guard < splitCount + 2) {
      guard += 1;
      let k = Math.floor((cursor - rel[0]) / unitM + 1e-9);
      if (k < 0) k = 0;
      if (k >= splitCount) k = splitCount - 1;

      const boundary = rel[0] + Math.min((k + 1) * unitM, coveredEnd);
      const partEnd = Math.min(segmentEnd, boundary);
      if (partEnd <= cursor + 1e-12) break;

      const frac = (partEnd - cursor) / span;
      const partDt = segDt * frac;
      const aFrac = (cursor - a) / span;
      const bFrac = (partEnd - a) / span;
      const midFrac = (aFrac + bFrac) / 2;
      const acc = accs[k];

      acc.elapsedTimeS += partDt;
      acc.movingTimeS += partDt * movingFrac;
      acc.gapDistanceM += partDt * lerp(g0, g1, midFrac);
      acc.elevGainM += dGain * frac;
      acc.elevLossM += dLoss * frac;

      if (partDt > 0) {
        const hrValue = lerpNullable(h0, h1, midFrac);
        if (hrValue !== null) {
          acc.hrSum += hrValue * partDt;
          acc.hrWeight += partDt;
        }
        if (movingFrac > 0) {
          const movingPart = partDt * movingFrac;
          const cadValue = lerpNullable(c0, c1, midFrac);
          if (cadValue !== null) {
            acc.cadSum += cadValue * movingPart;
            acc.cadWeight += movingPart;
          }
          const pwrValue = lerpNullable(p0, p1, midFrac);
          if (pwrValue !== null) {
            acc.pwrSum += pwrValue * movingPart;
            acc.pwrWeight += movingPart;
          }
        }
      }

      cursor = partEnd;
    }
  }

  // FC máxima: cada muestra pertenece al split que termina en su distancia
  // (un punto justo en el km 1 pertenece al split 1).
  for (let i = 0; i < n; i += 1) {
    const hr = input.hr[i];
    const relD = rel[i] - rel[0];
    if (hr === null || relD > coveredEnd + 1e-6) continue;
    let k: number;
    if (relD <= 1e-9) k = 0;
    else k = Math.ceil(relD / unitM - 1e-9) - 1;
    k = Math.min(splitCount - 1, Math.max(0, k));
    const acc = accs[k];
    if (acc.maxHr === null || hr > acc.maxHr) acc.maxHr = hr;
  }

  return accs.map((acc, k) => {
    const distanceM = acc.endDistanceM - acc.startDistanceM;
    const movingTimeS = acc.movingTimeS;
    const elapsedTimeS = acc.elapsedTimeS;
    const paceTime = movingTimeS > 0 ? movingTimeS : elapsedTimeS;
    const paceSPerKm = distanceM > 0 ? paceTime / (distanceM / 1000) : 0;
    const gapDenominator = movingTimeS > 0 ? movingTimeS : elapsedTimeS;
    const gapSPerKm =
      acc.gapDistanceM > 0 ? gapDenominator / (acc.gapDistanceM / 1000) : paceSPerKm;
    const isPartial =
      hasPartial &&
      k === splitCount - 1 &&
      acc.endDistanceM - acc.startDistanceM < unitM - eps;

    return {
      index: k + 1,
      startDistanceM: acc.startDistanceM,
      endDistanceM: acc.endDistanceM,
      distanceM,
      elapsedTimeS,
      movingTimeS,
      paceSPerKm,
      gapSPerKm,
      elevGainM: acc.elevGainM,
      elevLossM: acc.elevLossM,
      avgHr: acc.hrWeight > 0 ? acc.hrSum / acc.hrWeight : null,
      maxHr: acc.maxHr,
      avgCadence: acc.cadWeight > 0 ? acc.cadSum / acc.cadWeight : null,
      avgPower: acc.pwrWeight > 0 ? acc.pwrSum / acc.pwrWeight : null,
      partial: isPartial,
    };
  });
}
