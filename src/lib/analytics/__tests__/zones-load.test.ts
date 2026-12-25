import { describe, expect, it } from "vitest";
import {
  buildHrZones,
  buildPaceZones,
  classifyHrZone,
  classifyPaceZone,
  computeAerobicDecoupling,
  computeFitnessSeries,
  computeGradeDistribution,
  computeRtss,
  computeTrimp,
  computeZoneSummary,
  emptyZoneSummary,
  formLabel,
  gradeBucketIndex,
  resolveEngineSettings,
  type DecouplingInput,
} from "@/lib/analytics";

const HR_SETTINGS = { maxHr: 190, restHr: 55, thresholdPaceSPerKm: 270 };

describe("zonas de FC y ritmo/GAP", () => {
  it("construye 5 zonas de FC por Karvonen y clasifica por límites inferiores", () => {
    const zones = buildHrZones(190, 55);
    expect(zones.map((zone) => [zone.min, zone.max])).toEqual([
      [123, 136],
      [136, 150],
      [150, 163],
      [163, 177],
      [177, null],
    ]);

    expect(classifyHrZone(90, zones)).toBe(1);
    expect(classifyHrZone(122, zones)).toBe(1);
    expect(classifyHrZone(123, zones)).toBe(1);
    expect(classifyHrZone(135.9, zones)).toBe(1);
    expect(classifyHrZone(136, zones)).toBe(2);
    expect(classifyHrZone(149, zones)).toBe(2);
    expect(classifyHrZone(150, zones)).toBe(3);
    expect(classifyHrZone(163, zones)).toBe(4);
    expect(classifyHrZone(177, zones)).toBe(5);
    expect(classifyHrZone(250, zones)).toBe(5);
  });

  it("construye zonas de ritmo desde el umbral y clasifica de rápida a lenta", () => {
    const zones = buildPaceZones(270);
    expect(zones.map((zone) => [zone.minPaceSPerKm, zone.maxPaceSPerKm])).toEqual([
      [348.3, null],
      [307.8, 348.3],
      [286.2, 307.8],
      [270, 286.2],
      [null, 270],
    ]);

    expect(classifyPaceZone(200, zones)).toBe(5);
    expect(classifyPaceZone(270, zones)).toBe(5);
    expect(classifyPaceZone(270.1, zones)).toBe(4);
    expect(classifyPaceZone(286.2, zones)).toBe(4);
    expect(classifyPaceZone(286.3, zones)).toBe(3);
    expect(classifyPaceZone(307.8, zones)).toBe(3);
    expect(classifyPaceZone(307.9, zones)).toBe(2);
    expect(classifyPaceZone(348.3, zones)).toBe(2);
    expect(classifyPaceZone(349, zones)).toBe(1);
    expect(classifyPaceZone(0, zones)).toBe(1);
    expect(classifyPaceZone(Number.NaN, zones)).toBe(1);
  });

  it("distribuye tiempo en zonas de FC, ritmo y GAP (solo movimiento para ritmo)", () => {
    const zones = computeZoneSummary(
      {
        moving: [true, false, true, true, true],
        dtWeightS: [1, 1, 1, 1, 1],
        hr: [130, 140, 150, 180, null],
        velocity: [2.5, 0, 3, 5, 0],
        gapSpeed: [2, 0, 4, 5, 0],
      },
      HR_SETTINGS,
    );

    expect(zones.hr.map((bucket) => bucket.seconds)).toEqual([1, 1, 1, 0, 1]);
    expect(zones.hr.map((bucket) => bucket.percent)).toEqual([25, 25, 25, 0, 25]);
    expect(zones.hr[0]).toMatchObject({ zone: 1, name: "Recuperación", min: 123, max: 136 });
    expect(zones.hr[4]).toMatchObject({ zone: 5, name: "VO₂ máx", min: 177, max: null });

    expect(zones.pace.map((bucket) => bucket.seconds)).toEqual([1, 1, 0, 0, 1]);
    expect(zones.pace[0].percent).toBeCloseTo(100 / 3, 9);
    expect(zones.pace[4].percent).toBeCloseTo(100 / 3, 9);
    expect(zones.pace[4]).toMatchObject({ min: null, max: 270 });

    expect(zones.gap.map((bucket) => bucket.seconds)).toEqual([1, 0, 0, 0, 2]);
    expect(zones.gap[0].percent).toBeCloseTo(100 / 3, 9);
    expect(zones.gap[4].percent).toBeCloseTo(200 / 3, 9);
    expect(zones.gap[0]).toMatchObject({ min: 348.3, max: null });
  });

  it("devuelve ceros sin datos y usa zonas por defecto si faltan en los ajustes", () => {
    const empty = computeZoneSummary(
      { moving: [], dtWeightS: [], hr: [], velocity: [], gapSpeed: [] },
      {},
    );
    expect(empty.hr).toHaveLength(5);
    expect(empty.pace).toHaveLength(5);
    expect(empty.gap).toHaveLength(5);
    for (const bucket of [...empty.hr, ...empty.pace, ...empty.gap]) {
      expect(bucket.seconds).toBe(0);
      expect(bucket.percent).toBe(0);
    }

    const customSettings = resolveEngineSettings({ ...HR_SETTINGS, units: "km" });
    const summary = emptyZoneSummary(customSettings);
    expect(summary.hr[2].name).toBe("Tempo");
    expect(summary.pace[4].max).toBe(270);

    // Pesos cero o no positivos se ignoran
    const zeroWeights = computeZoneSummary(
      {
        moving: [true, true],
        dtWeightS: [0, -1],
        hr: [150, 150],
        velocity: [3, 3],
        gapSpeed: [3, 3],
      },
      HR_SETTINGS,
    );
    expect(zeroWeights.hr.every((bucket) => bucket.seconds === 0)).toBe(true);
  });
});

describe("distribución por rango de pendiente", () => {
  it("clasifica los límites de bucket correctamente", () => {
    expect(gradeBucketIndex(-0.2)).toBe(0);
    expect(gradeBucketIndex(-0.0601)).toBe(0);
    expect(gradeBucketIndex(-0.06)).toBe(1);
    expect(gradeBucketIndex(-0.0201)).toBe(1);
    expect(gradeBucketIndex(-0.02)).toBe(2);
    expect(gradeBucketIndex(0.0199)).toBe(2);
    expect(gradeBucketIndex(0.02)).toBe(3);
    expect(gradeBucketIndex(0.0599)).toBe(3);
    expect(gradeBucketIndex(0.06)).toBe(4);
    expect(gradeBucketIndex(0.0999)).toBe(4);
    expect(gradeBucketIndex(0.1)).toBe(5);
    expect(gradeBucketIndex(0.3)).toBe(5);
  });

  it("acumula segundos y distancia por bucket ignorando paradas", () => {
    const buckets = computeGradeDistribution({
      grade: [-0.08, -0.05, -0.01, 0.04, 0.07, 0.12, 0.2],
      moving: [true, true, true, true, true, true, false],
      dtWeightS: [10, 10, 10, 10, 10, 10, 10],
      velocity: [3, 3, 3, 3, 3, 3, 3],
    });

    expect(buckets).toHaveLength(6);
    expect(buckets.map((bucket) => bucket.key)).toEqual([
      "strong_down",
      "down",
      "flat",
      "mod_up",
      "steep_up",
      "wall",
    ]);
    expect(buckets.map((bucket) => bucket.seconds)).toEqual([10, 10, 10, 10, 10, 10]);
    for (const bucket of buckets) {
      expect(bucket.distanceM).toBeCloseTo(30, 9);
      expect(bucket.timePct).toBeCloseTo(100 / 6, 9);
      expect(bucket.distancePct).toBeCloseTo(100 / 6, 9);
    }
    expect(buckets[0]).toMatchObject({ label: "Bajada fuerte", minPct: null, maxPct: -6 });
    expect(buckets[5]).toMatchObject({ label: "Muro", minPct: 10, maxPct: null });
  });

  it("devuelve porcentajes a cero sin movimiento", () => {
    const buckets = computeGradeDistribution({
      grade: [0.05, -0.05],
      moving: [false, false],
      dtWeightS: [1, 1],
      velocity: [3, 3],
    });
    expect(buckets.every((bucket) => bucket.seconds === 0 && bucket.timePct === 0)).toBe(true);
    expect(buckets.every((bucket) => bucket.distancePct === 0)).toBe(true);
  });
});

describe("carga: TRIMP y rTSS", () => {
  it("TRIMP exponencial de Banister con FC media válida", () => {
    const hrr = (150 - 55) / (190 - 55);
    const expected = 60 * hrr * 0.64 * Math.exp(1.92 * hrr);
    expect(computeTrimp(150, 3600, 190, 55)).toBeCloseTo(expected, 9);
    expect(computeTrimp(150, 1800, 190, 55)).toBeCloseTo(expected / 2, 9);
  });

  it("TRIMP: límites, clamp de reserva y ausencia de FC", () => {
    expect(computeTrimp(null, 3600, 190, 55)).toBeNull();
    expect(computeTrimp(0, 3600, 190, 55)).toBeNull();
    expect(computeTrimp(150, 0, 190, 55)).toBeNull();
    expect(computeTrimp(150, 3600, 50, 55)).toBeNull();
    expect(computeTrimp(55, 3600, 190, 55)).toBe(0);

    const clampedHrr = 1.2;
    const expected = 60 * clampedHrr * 0.64 * Math.exp(1.92 * clampedHrr);
    expect(computeTrimp(300, 3600, 190, 55)).toBeCloseTo(expected, 9);
  });

  it("rTSS: 1 hora al ritmo umbral = 100, escalado cuadrático con la intensidad", () => {
    const thresholdSpeed = 1000 / 270;
    expect(computeRtss(thresholdSpeed, 3600, 270)).toBeCloseTo(100, 9);
    expect(computeRtss(thresholdSpeed, 1800, 270)).toBeCloseTo(50, 9);
    expect(computeRtss(thresholdSpeed * 2, 3600, 270)).toBeCloseTo(400, 9);
    expect(computeRtss(thresholdSpeed * 0.5, 3600, 270)).toBeCloseTo(25, 9);
  });

  it("rTSS devuelve 0 sin velocidad GAP, sin tiempo o con umbral inválido", () => {
    expect(computeRtss(null, 3600, 270)).toBe(0);
    expect(computeRtss(0, 3600, 270)).toBe(0);
    expect(computeRtss(3, 0, 270)).toBe(0);
    expect(computeRtss(3, 3600, 0)).toBe(0);
  });
});

/** Serie de n+1 muestras a 1 Hz, en movimiento, con GAP 3 m/s y pesos 1. */
function decouplingSeries(
  n: number,
  hrFor: (index: number) => number | null,
  options?: { movingOffBefore?: number; movingOffAfter?: number; gap?: number },
): DecouplingInput {
  const length = n + 1;
  const moving = Array.from({ length }, (_, i) => {
    if (options?.movingOffBefore !== undefined && i < options.movingOffBefore) return false;
    if (options?.movingOffAfter !== undefined && i > options.movingOffAfter) return false;
    return true;
  });
  return {
    t: Array.from({ length }, (_, i) => i),
    moving,
    gapSpeed: new Array<number>(length).fill(options?.gap ?? 3),
    hr: Array.from({ length }, (_, i) => hrFor(i)),
    dtWeightS: new Array<number>(length).fill(1),
  };
}

describe("aerobic decoupling (Pa:Hr)", () => {
  it("detecta deriva de FC: misma velocidad GAP con más pulsaciones = positivo", () => {
    // n=1500 -> warmup 225 s; primera mitad t=225..862, segunda t=863..1500
    const result = computeAerobicDecoupling(
      decouplingSeries(1500, (i) => (i <= 862 ? 150 : 158)),
      { maxHr: 190, restHr: 55 },
    );
    expect(result).not.toBeNull();
    expect(result!).toBeCloseTo((1 - 150 / 158) * 100, 6);
  });

  it("sin cambios de FC la deriva es 0; con FC bajando es negativa", () => {
    const steady = computeAerobicDecoupling(decouplingSeries(1500, () => 150), {
      maxHr: 190,
      restHr: 55,
    });
    expect(steady).toBeCloseTo(0, 9);

    const improving = computeAerobicDecoupling(
      decouplingSeries(1500, (i) => (i <= 862 ? 158 : 150)),
      { maxHr: 190, restHr: 55 },
    );
    expect(improving!).toBeLessThan(0);
    expect(improving!).toBeCloseTo((1 - 158 / 150) * 100, 6);
  });

  it("ignora calentamiento, FC fuera de banda y muestras sin movimiento", () => {
    // FC baja (100) en la primera parte: fuera de banda; luego 160 estable
    const lowHr = computeAerobicDecoupling(
      decouplingSeries(1500, (i) => (i < 500 ? 100 : 160)),
      { maxHr: 190, restHr: 55 },
    );
    expect(lowHr).toBeCloseTo(0, 9);

    // FC por encima del 95 % de FCmáx: también fuera de banda
    const highHr = computeAerobicDecoupling(
      decouplingSeries(1500, (i) => (i < 800 ? 185 : 160)),
      { maxHr: 190, restHr: 55 },
    );
    expect(highHr).toBeCloseTo(0, 9);

    // Segunda mitad sin movimiento (aunque la FC sea alta): no debe contar
    const stopped = computeAerobicDecoupling(
      decouplingSeries(1500, (i) => (i <= 862 ? 150 : 178), { movingOffAfter: 862 }),
      { maxHr: 190, restHr: 55 },
    );
    expect(stopped).toBeCloseTo(0, 9);
  });

  it("devuelve null si no hay parte estable suficiente o datos válidos", () => {
    // 350 s -> warmup 52.5 s -> quedan 298 muestras < 300 s exigidos
    expect(
      computeAerobicDecoupling(decouplingSeries(350, () => 150), { maxHr: 190, restHr: 55 }),
    ).toBeNull();
    expect(
      computeAerobicDecoupling(
        { t: [], moving: [], gapSpeed: [], hr: [], dtWeightS: [] },
        { maxHr: 190, restHr: 55 },
      ),
    ).toBeNull();
    expect(
      computeAerobicDecoupling(
        decouplingSeries(1500, () => null),
        { maxHr: 190, restHr: 55 },
      ),
    ).toBeNull();
    // Sin tiempo transcurrido
    expect(
      computeAerobicDecoupling(
        { t: [0, 0], moving: [true, true], gapSpeed: [3, 3], hr: [150, 150], dtWeightS: [0, 0] },
        { maxHr: 190, restHr: 55 },
      ),
    ).toBeNull();
  });
});

describe("CTL / ATL / TSB", () => {
  it("con carga constante de 100 durante 42 días converge según la recurrencia EWMA", () => {
    const loads = Array.from({ length: 42 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
      return { date, load: 100 };
    });
    const series = computeFitnessSeries(loads);
    expect(series).toHaveLength(42);

    const ctlExpected = 100 * (1 - (41 / 42) ** 42);
    const atlExpected = 100 * (1 - (6 / 7) ** 42);
    const last = series[series.length - 1];
    expect(last.ctl).toBeCloseTo(ctlExpected, 9);
    expect(last.atl).toBeCloseTo(atlExpected, 9);
    expect(last.tsb).toBeCloseTo(ctlExpected - atlExpected, 9);
    expect(last.date).toBe("2026-02-11");

    expect(series[0].ctl).toBeCloseTo(100 / 42, 12);
    expect(series[0].atl).toBeCloseTo(100 / 7, 12);
    expect(series[0].tsb).toBeLessThan(0);
  });

  it("rellena con ceros los días sin carga y decae la forma", () => {
    const series = computeFitnessSeries([{ date: "2026-01-03", load: 100 }], {
      startDate: "2026-01-01",
      endDate: "2026-01-05",
    });
    expect(series.map((point) => point.date)).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
      "2026-01-05",
    ]);
    expect(series.map((point) => point.load)).toEqual([0, 0, 100, 0, 0]);
    expect(series[0].ctl).toBe(0);
    expect(series[2].ctl).toBeCloseTo(100 / 42, 12);
    expect(series[2].atl).toBeCloseTo(100 / 7, 12);
    expect(series[3].ctl).toBeCloseTo((100 / 42) * (41 / 42), 12);
    expect(series[3].atl).toBeCloseTo((100 / 7) * (6 / 7), 12);
    expect(series[4].tsb).toBeLessThan(0);
  });

  it("agrega varias cargas del mismo día y admite fechas ISO", () => {
    const series = computeFitnessSeries(
      [
        { date: "2026-01-01", load: 50 },
        { date: "2026-01-01T18:00:00Z", load: 60 },
        { date: "2026-01-02", load: 70 },
      ],
      { ctlDays: 2, atlDays: 1 },
    );
    expect(series).toHaveLength(2);
    expect(series[0].load).toBe(110);
    expect(series[0].ctl).toBeCloseTo(55, 12);
    expect(series[0].atl).toBeCloseTo(110, 12);
    expect(series[0].tsb).toBeCloseTo(-55, 12);
    expect(series[1].load).toBe(70);
    expect(series[1].ctl).toBeCloseTo(55 + (70 - 55) / 2, 12);
    expect(series[1].atl).toBeCloseTo(70, 12);
    expect(series[1].tsb).toBeCloseTo(-7.5, 12);
  });

  it("ignora cargas inválidas, trunca rangos enormes y maneja rangos vacíos", () => {
    const ignored = computeFitnessSeries(
      [
        { date: "2026-01-01", load: 0 },
        { date: "2026-01-01", load: -50 },
        { date: "2026-01-01", load: Number.NaN },
        { date: "bad-date", load: 100 },
      ],
      { startDate: "2026-01-01", endDate: "2026-01-03" },
    );
    expect(ignored.map((point) => point.load)).toEqual([0, 0, 0]);
    expect(computeFitnessSeries([])).toEqual([]);
    expect(
      computeFitnessSeries([], { startDate: "2026-01-05", endDate: "2026-01-01" }),
    ).toEqual([]);

    const truncated = computeFitnessSeries(
      [
        { date: "2026-01-01", load: 100 },
        { date: "2026-01-10", load: 50 },
      ],
      { startDate: "2026-01-01", endDate: "2026-01-10", maxDays: 3 },
    );
    expect(truncated).toHaveLength(3);
    expect(truncated.map((point) => point.date)).toEqual([
      "2026-01-08",
      "2026-01-09",
      "2026-01-10",
    ]);
    expect(truncated[2].load).toBe(50);
  });

  it("etiqueta la forma cualitativa a partir del TSB", () => {
    expect(formLabel(10.01)).toEqual({ label: "Fresco", tone: "fresh" });
    expect(formLabel(10)).toEqual({ label: "Neutro", tone: "neutral" });
    expect(formLabel(0)).toEqual({ label: "Neutro", tone: "neutral" });
    expect(formLabel(-10)).toEqual({ label: "Neutro", tone: "neutral" });
    expect(formLabel(-10.01)).toEqual({ label: "Cargado", tone: "load" });
  });
});
