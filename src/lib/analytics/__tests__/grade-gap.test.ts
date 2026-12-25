import { describe, expect, it } from "vitest";
import {
  computeGapSeries,
  computeGradeSeries,
  elevationAtDistance,
  gapPaceFromSpeed,
  MINETTI_FLAT_COST,
  minettiCost,
  minettiGapFactor,
} from "@/lib/analytics";

describe("Minetti: coste energético y GAP", () => {
  it("el coste en llano es 3.6 J/kg/m y el factor relativo es 1", () => {
    expect(MINETTI_FLAT_COST).toBe(3.6);
    expect(minettiCost(0)).toBeCloseTo(3.6, 12);
    expect(minettiGapFactor(0)).toBeCloseTo(1, 12);
  });

  it("subir encarece y bajar suavemente abarata el coste", () => {
    expect(minettiCost(0.05)).toBeGreaterThan(minettiCost(0));
    expect(minettiCost(0.1)).toBeGreaterThan(minettiCost(0.05));
    expect(minettiCost(-0.05)).toBeLessThan(minettiCost(0));
    expect(minettiCost(-0.1)).toBeLessThan(minettiCost(-0.05));
    expect(minettiGapFactor(0.05)).toBeGreaterThan(1);
    expect(minettiGapFactor(-0.1)).toBeLessThan(1);
    // Pendientes muy pronunciadas vuelven a encarecer la bajada
    expect(minettiCost(-0.4)).toBeGreaterThan(minettiCost(-0.2));
  });

  it("limita la pendiente al rango validado [-0.45, +0.45]", () => {
    expect(minettiCost(0.9)).toBe(minettiCost(0.45));
    expect(minettiCost(-0.9)).toBe(minettiCost(-0.45));
    expect(minettiGapFactor(0.8)).toBeCloseTo(minettiGapFactor(0.45), 12);
  });

  it("gapPaceFromSpeed: en llano coincide con el ritmo real y en subida es más lento", () => {
    expect(gapPaceFromSpeed(3, 0)).toBeCloseTo(1000 / 3, 9);
    expect(gapPaceFromSpeed(3, 0.05)).toBeCloseTo((1000 * minettiGapFactor(0.05)) / 3, 9);
    expect(gapPaceFromSpeed(3, 0.05)!).toBeGreaterThan(gapPaceFromSpeed(3, 0)!);
    expect(gapPaceFromSpeed(3, -0.1)!).toBeLessThan(gapPaceFromSpeed(3, 0)!);
    expect(gapPaceFromSpeed(0, 0.05)).toBeNull();
    expect(gapPaceFromSpeed(-2, 0)).toBeNull();
    expect(gapPaceFromSpeed(Number.NaN, 0)).toBeNull();
  });
});

describe("elevación interpolada por distancia", () => {
  it("interpola dentro de un tramo y respeta los extremos", () => {
    expect(elevationAtDistance([0, 10, 20], [100, 110, 120], 5)).toBeCloseTo(105, 9);
    expect(elevationAtDistance([0, 10, 20], [100, 110, 120], 10)).toBe(110);
    expect(elevationAtDistance([0, 10, 20], [100, 110, 120], 0)).toBe(100);
    expect(elevationAtDistance([0, 10, 20], [100, 110, 120], 99)).toBe(120);
    expect(elevationAtDistance([], [], 5)).toBeNull();
  });

  it("gestiona huecos en la elevación", () => {
    expect(elevationAtDistance([0, 10, 20], [100, 110, null], 20)).toBeNull();
    expect(elevationAtDistance([0, 10, 20], [100, 110, null], 15)).toBe(110);
    expect(elevationAtDistance([0, 10, 20], [null, 110, 120], 15)).toBe(115);
    expect(elevationAtDistance([0, 10, 20], [100, null, 120], 5)).toBe(100);
    expect(elevationAtDistance([0, 10, 20], [null, null, null], 5)).toBeNull();
    expect(elevationAtDistance([5, 15], [200, 300], 15)).toBe(300);
  });
});

describe("pendiente sobre ventana móvil de distancia", () => {
  it("calcula la pendiente usando exactamente la ventana de distancia", () => {
    const result = computeGradeSeries([0, 100, 110], [0, 10, 10.5], 30, 0.3);
    expect(result.gradeForGap[0]).toBe(0);
    expect(result.gradeForGap[1]).toBeCloseTo(0.1, 9);
    expect(result.gradeForGap[2]).toBeCloseTo((10.5 - 8) / 30, 9);
  });

  it("al inicio usa el tramo disponible desde la primera muestra", () => {
    const result = computeGradeSeries([0, 10, 20], [0, 1, 2], 30, 0.3);
    expect(result.gradeForGap).toEqual([0, 0.1, 0.1]);
    // Con menos de 0.5 m de distancia horizontal no se calcula pendiente
    const tiny = computeGradeSeries([0, 0.2, 5], [0, 1, 2], 30, 0.3);
    expect(tiny.gradeForGap[1]).toBe(0);
    expect(tiny.gradeForGap[2]).toBeCloseTo(0.4, 9);
  });

  it("limita la pendiente a ±45 % para GAP y al clamp de visualización", () => {
    const steepUp = computeGradeSeries([0, 100], [0, 50], 30, 0.3);
    expect(steepUp.gradeForGap[1]).toBeCloseTo(0.45, 12);
    expect(steepUp.gradeDisplay[1]).toBeCloseTo(0.3, 12);

    const steepDown = computeGradeSeries([0, 100], [0, -50], 30, 0.2);
    expect(steepDown.gradeForGap[1]).toBeCloseTo(-0.45, 12);
    expect(steepDown.gradeDisplay[1]).toBeCloseTo(-0.2, 12);

    const custom = computeGradeSeries([0, 100], [0, 10], 20, 0.05);
    expect(custom.gradeForGap[1]).toBeCloseTo(0.1, 9);
    expect(custom.gradeDisplay[1]).toBeCloseTo(0.05, 12);
  });

  it("no calcula pendiente si falta elevación", () => {
    expect(computeGradeSeries([0, 100, 200], [null, 10, null], 30).gradeForGap).toEqual([
      0, 0, 0,
    ]);
    expect(computeGradeSeries([0, 0.2], [0, 1], 30).gradeDisplay).toEqual([0, 0]);
    expect(computeGradeSeries([], [], 30).gradeForGap).toEqual([]);
  });
});

describe("series GAP", () => {
  it("solo asigna velocidad GAP a muestras en movimiento con velocidad positiva", () => {
    const grade = [0.05, 0.05, 0, 0, 0];
    const { gapSpeed, gapPace } = computeGapSeries([3, 0, 3, 3, -1], grade, [
      true,
      false,
      true,
      false,
      true,
    ]);

    const uphill = 3 / minettiGapFactor(0.05);
    expect(gapSpeed[0]).toBeCloseTo(uphill, 12);
    expect(gapPace[0]).toBeCloseTo(1000 / uphill, 9);
    expect(gapSpeed[1]).toBe(0);
    expect(gapPace[1]).toBeNull();
    expect(gapSpeed[2]).toBe(3);
    expect(gapPace[2]).toBeCloseTo(1000 / 3, 9);
    expect(gapSpeed[3]).toBe(0);
    expect(gapPace[3]).toBeNull();
    expect(gapSpeed[4]).toBe(0);
    expect(gapPace[4]).toBeNull();
  });

  it("funciona con arrays vacíos", () => {
    expect(computeGapSeries([], [], [])).toEqual({ gapSpeed: [], gapPace: [] });
  });
});
