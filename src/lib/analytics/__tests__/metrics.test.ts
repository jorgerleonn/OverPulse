import { describe, expect, it } from "vitest";
import {
  computeActivityMetrics,
  computeBestEfforts,
  recomputeFromColumns,
  recalculationInputFromColumns,
  type RawStreamPoint,
} from "@/lib/analytics";

const LAT0 = 40;
const LON0 = -3.7;
const RAD = Math.PI / 180;

function lonOffsetForMeters(latDeg: number, metersEast: number): number {
  return metersEast / (6_371_008.8 * RAD * Math.cos(latDeg * RAD));
}

interface FlatRunOptions {
  distanceM?: number;
  speedMs?: number;
  alt?: (index: number, distM: number) => number | null;
  hr?: number | null;
  cadence?: number | null;
  power?: number | null;
  withDeviceDistance?: boolean;
}

/** Actividad plana sintética a velocidad constante con GPS y distancia. */
function makeFlatRun(options: FlatRunOptions = {}): RawStreamPoint[] {
  const total = options.distanceM ?? 3000;
  const speed = options.speedMs ?? 3;
  const intervals = Math.round(total / speed);
  const points: RawStreamPoint[] = [];
  for (let i = 0; i <= intervals; i += 1) {
    const dist = i * speed;
    const lat = LAT0;
    const lon = LON0 + lonOffsetForMeters(lat, dist);
    const point: RawStreamPoint = {
      t: i,
      lat,
      lon,
      alt: options.alt ? options.alt(i, dist) : 100,
      hr: options.hr === undefined ? 150 : options.hr,
      cad: options.cadence === undefined ? 180 : options.cadence,
      pwr: options.power === undefined ? 250 : options.power,
    };
    if (options.withDeviceDistance !== false) point.dist = dist;
    points.push(point);
  }
  return points;
}

describe("orquestador computeActivityMetrics", () => {
  it("actividad plana de 3 km a 3 m/s: resumen, splits, best efforts, zonas y carga", () => {
    const metrics = computeActivityMetrics(makeFlatRun(), {
      maxHr: 190,
      restHr: 55,
      thresholdPaceSPerKm: 270,
      units: "km",
    });

    const { summary, splits, bestEfforts, zones, gradeDistribution, streams } = metrics;

    expect(summary.distanceM).toBeCloseTo(3000, 20);
    expect(summary.elapsedTimeS).toBeCloseTo(1000, 9);
    expect(summary.movingTimeS).toBeCloseTo(1000, 9);
    expect(summary.elevationGainM).toBe(0);
    expect(summary.elevationLossM).toBe(0);
    expect(summary.minElevM).toBe(100);
    expect(summary.maxElevM).toBe(100);
    expect(summary.avgSpeedMs).toBeCloseTo(3, 9);
    expect(summary.avgPaceSPerKm).toBeCloseTo(1000 / 3, 1);
    expect(summary.avgGapSpeedMs).toBeCloseTo(3, 6);
    expect(summary.avgGapSPerKm).toBeCloseTo(1000 / 3, 1);
    expect(summary.avgHr).toBe(150);
    expect(summary.maxHr).toBe(150);
    expect(summary.avgCadence).toBe(180);
    expect(summary.avgPower).toBe(250);
    expect(summary.avgStrideM).toBeCloseTo(1, 6);

    const hrr = (150 - 55) / (190 - 55);
    const expectedTrimp = (1000 / 60) * hrr * 0.64 * Math.exp(1.92 * hrr);
    expect(summary.trimp).toBeCloseTo(expectedTrimp, 1);
    const intensity = 3 / (1000 / 270);
    expect(summary.rtss).toBeCloseTo((1000 / 3600) * intensity ** 2 * 100, 1);
    expect(summary.aerobicDecouplingPct).toBeCloseTo(0, 6);

    // Splits de 1 km exactos
    expect(splits).toHaveLength(3);
    for (const [index, split] of splits.entries()) {
      expect(split.index).toBe(index + 1);
      expect(split.distanceM).toBeCloseTo(1000, 9);
      expect(split.paceSPerKm).toBeCloseTo(1000 / 3, 1);
      expect(split.gapSPerKm).toBeCloseTo(1000 / 3, 1);
      expect(split.elevGainM).toBe(0);
      expect(split.avgHr).toBe(150);
      expect(split.maxHr).toBe(150);
      expect(split.avgCadence).toBe(180);
      expect(split.avgPower).toBe(250);
      expect(split.partial).toBe(false);
    }

    // Best efforts disponibles: 400 m, 1 km y 1 milla
    expect(bestEfforts.map((effort) => effort.key)).toEqual(["400m", "1k", "1mi"]);
    expect(bestEfforts[0].durationS).toBeCloseTo(400 / 3, 9);
    expect(bestEfforts[1].durationS).toBeCloseTo(1000 / 3, 9);
    expect(bestEfforts[2].durationS).toBeCloseTo(1609.344 / 3, 9);
    expect(bestEfforts[2].paceSPerKm).toBeCloseTo(1000 / 3, 9);

    // Zonas: FC 150 -> Z3; ritmo 333.3 s/km -> Z2 (GAP igual)
    expect(zones.hr.map((bucket) => bucket.zone)).toEqual([1, 2, 3, 4, 5]);
    expect(zones.hr[2].percent).toBeCloseTo(100, 6);
    expect(zones.hr[2].seconds).toBeCloseTo(1000, 6);
    expect(zones.pace[1].percent).toBeCloseTo(100, 6);
    expect(zones.gap[1].percent).toBeCloseTo(100, 6);
    expect(zones.pace[1].seconds).toBeCloseTo(1000, 6);

    // Pendiente: todo llano
    expect(gradeDistribution[2].key).toBe("flat");
    expect(gradeDistribution[2].timePct).toBeCloseTo(100, 6);
    expect(gradeDistribution[2].distancePct).toBeCloseTo(100, 6);
    expect(gradeDistribution.filter((bucket) => bucket.key !== "flat").every((b) => b.seconds === 0)).toBe(true);

    // Columnas compactas
    expect(streams.columns.t).toHaveLength(1001);
    expect(streams.columns.t[1000]).toBe(1000);
    expect(streams.columns.dist[1000]).toBe(3000);
    expect(streams.columns.alt[0]).toBe(100);
    expect(streams.columns.alt_smooth[500]).toBe(100);
    expect(streams.columns.vel[500]).toBe(3);
    expect(streams.columns.grade[500]).toBe(0);
    expect(streams.columns.gap_pace[500]).toBeCloseTo(333.3, 1);
    expect(streams.columns.lat[500]).toBe(LAT0);
    expect(streams.columns.lon[500]).toBeGreaterThan(LON0);
    expect(streams.columns.hr[500]).toBe(150);
    expect(streams.columns.cad[500]).toBe(180);
    expect(streams.columns.pwr[500]).toBe(250);
  });

  it("usa Haversine si falta distancia e ignora un salto GPS imposible", () => {
    const points: RawStreamPoint[] = [];
    for (let i = 0; i <= 20; i += 1) {
      const lat = i >= 10 ? LAT0 + 0.002 : LAT0;
      // Cada tramo válido avanza 3 m al este; el salto latitudinal de i=9 a i=10 es imposible
      const eastMeters = (i <= 9 ? i : i - 1) * 3;
      points.push({
        t: i,
        lat,
        lon: LON0 + lonOffsetForMeters(LAT0, eastMeters),
        alt: 100,
        hr: 140,
        cad: 176,
        pwr: 220,
      });
    }

    const metrics = computeActivityMetrics(points);
    // 9 tramos de 3 m antes del salto + 10 tramos de 3 m después = 57 m
    expect(metrics.summary.distanceM).toBeGreaterThan(55);
    expect(metrics.summary.distanceM).toBeLessThan(59);
    expect(metrics.streams.columns.dist[20]).toBeCloseTo(metrics.summary.distanceM, 0);
    expect(metrics.summary.elapsedTimeS).toBe(20);
    expect(metrics.summary.movingTimeS).toBeGreaterThan(15);
    expect(metrics.summary.movingTimeS).toBeLessThanOrEqual(20);
    // 57 m supera el mínimo del split parcial (10 m): un único split parcial
    expect(metrics.splits).toHaveLength(1);
    expect(metrics.splits[0].partial).toBe(true);
    expect(metrics.splits[0].distanceM).toBeCloseTo(metrics.summary.distanceM, 2);
    expect(metrics.bestEfforts).toEqual([]);
  });

  it("suaviza elevación y aplica histéresis: el ruido no infla el D+", () => {
    const raw = makeFlatRun({
      distanceM: 2000,
      speedMs: 3,
      alt: (i, dist) => 100 + dist * 0.01 + (i % 2 === 0 ? 0.8 : -0.8),
    });

    const unfiltered = computeActivityMetrics(raw, {
      elevSmoothWindow: 1,
      elevHysteresisM: 0,
    });
    const filtered = computeActivityMetrics(raw, {
      elevSmoothWindow: 7,
      elevHysteresisM: 2,
    });

    expect(unfiltered.summary.elevationGainM).toBeGreaterThan(500);
    expect(filtered.summary.elevationGainM).toBeGreaterThan(15);
    expect(filtered.summary.elevationGainM).toBeLessThan(30);
    expect(filtered.summary.elevationGainM).toBeLessThan(unfiltered.summary.elevationGainM / 10);
    expect(filtered.summary.minElevM).toBeGreaterThan(99);
    expect(filtered.summary.maxElevM).toBeLessThan(121);
    // Perfil neto ~+20 m: D- debe ser pequeño tras el filtro
    expect(filtered.summary.elevationLossM).toBeLessThan(3);
  });

  it("detecta paradas con el umbral de velocidad y las excluye del tiempo en movimiento", () => {
    const points: RawStreamPoint[] = [];
    let dist = 0;
    let t = 0;
    const push = (hr = 150) => {
      const lat = LAT0;
      const lon = LON0 + lonOffsetForMeters(lat, dist);
      points.push({ t, lat, lon, dist, alt: 100, hr, cad: 180, pwr: 250 });
    };
    // 10 min corriendo a 3 m/s
    for (let i = 0; i <= 600; i += 1) {
      dist = i * 3;
      t = i;
      push();
    }
    // 60 s parado (misma distancia)
    for (let i = 1; i <= 60; i += 1) {
      t = 600 + i;
      push();
    }
    // 10 min más corriendo
    for (let i = 1; i <= 600; i += 1) {
      t = 660 + i;
      dist = 1800 + i * 3;
      push();
    }

    const metrics = computeActivityMetrics(points, { minMovingSpeedMs: 0.8 });
    expect(metrics.summary.elapsedTimeS).toBe(1260);
    expect(metrics.summary.distanceM).toBeCloseTo(3600, 9);
    expect(metrics.summary.movingTimeS).toBeGreaterThan(1190);
    expect(metrics.summary.movingTimeS).toBeLessThan(1240);
    expect(metrics.summary.avgPaceSPerKm!).toBeGreaterThan(333.4);
    expect(metrics.summary.avgPaceSPerKm!).toBeLessThan(345);

    expect(metrics.splits).toHaveLength(4);
    expect(metrics.splits[3].partial).toBe(true);
    const split2 = metrics.splits[1];
    expect(split2.elapsedTimeS - split2.movingTimeS).toBeGreaterThan(50);
    expect(metrics.splits[0].elapsedTimeS - metrics.splits[0].movingTimeS).toBeLessThan(8);

    const totalMoving = metrics.splits.reduce((sum, split) => sum + split.movingTimeS, 0);
    expect(totalMoving).toBeCloseTo(metrics.summary.movingTimeS, 0);
  });

  it("un umbral de movimiento inalcanzable deja la actividad sin tiempo en movimiento", () => {
    const metrics = computeActivityMetrics(makeFlatRun({ speedMs: 2.5 }), {
      minMovingSpeedMs: 2.8,
    });
    expect(metrics.summary.movingTimeS).toBe(0);
    expect(metrics.summary.avgPaceSPerKm).toBeNull();
    expect(metrics.summary.avgGapSPerKm).toBeNull();
    expect(metrics.summary.avgStrideM).toBeNull();
    expect(metrics.summary.trimp).toBeNull();
    expect(metrics.summary.rtss).toBe(0);
    expect(metrics.summary.aerobicDecouplingPct).toBeNull();
    expect(metrics.splits).toHaveLength(3);
    expect(metrics.splits[0].movingTimeS).toBe(0);
    expect(metrics.splits[0].paceSPerKm).toBeCloseTo(400, 1);
    // Las zonas de FC siguen contabilizando el tiempo con pulso registrado
    expect(metrics.zones.hr[2].percent).toBeCloseTo(100, 6);
    expect(metrics.zones.pace.every((bucket) => bucket.seconds === 0)).toBe(true);
    expect(metrics.gradeDistribution[2].timePct).toBe(0);
  });

  it("respeta unidades en millas para los splits", () => {
    const metrics = computeActivityMetrics(makeFlatRun(), { units: "mi" });
    expect(metrics.splits).toHaveLength(2);
    expect(metrics.splits[0].distanceM).toBeCloseTo(1609.344, 6);
    expect(metrics.splits[0].partial).toBe(false);
    expect(metrics.splits[1].distanceM).toBeCloseTo(3000 - 1609.344, 6);
    expect(metrics.splits[1].partial).toBe(true);
  });

  it("devuelve métricas vacías coherentes sin puntos o con un único punto", () => {
    const empty = computeActivityMetrics([]);
    expect(empty.summary).toEqual({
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
    });
    expect(empty.streams.columns.t).toEqual([]);
    expect(empty.splits).toEqual([]);
    expect(empty.bestEfforts).toEqual([]);
    expect(empty.zones.hr).toHaveLength(5);
    expect(empty.gradeDistribution).toHaveLength(6);
    expect(empty.gradeDistribution.every((bucket) => bucket.timePct === 0)).toBe(true);

    const single = computeActivityMetrics([{ t: 10, lat: LAT0, lon: LON0, dist: 0 }]);
    expect(single.summary.distanceM).toBe(0);
    expect(single.summary.elapsedTimeS).toBe(0);
    expect(single.summary.movingTimeS).toBe(0);
    expect(single.streams.columns.t).toEqual([0]);
  });

  it("recalcula desde columnas compactas y aplica nuevos ajustes de pendiente", () => {
    const raw = makeFlatRun({
      distanceM: 1500,
      speedMs: 3,
      alt: (_, dist) => 100 + dist * 0.05, // 5 % constante
    });
    const original = computeActivityMetrics(raw, { gradeWindowM: 30 });
    const columns = original.streams.columns;

    const points = recalculationInputFromColumns(columns);
    expect(points).toHaveLength(columns.t.length);
    expect(points[0]).toMatchObject({ t: 0, dist: 0, alt: 100, hr: 150, cad: 180, pwr: 250 });

    const recomputed = recomputeFromColumns(columns, { gradeWindowM: 30 });
    expect(recomputed.summary.distanceM).toBeCloseTo(original.summary.distanceM, 0);
    expect(recomputed.summary.movingTimeS).toBeCloseTo(original.summary.movingTimeS, 0);
    expect(recomputed.splits).toHaveLength(original.splits.length);
    // La altitud se guardó con 0.1 m de precisión: el D+ puede variar ligeramente
    expect(Math.abs(recomputed.summary.elevationGainM - original.summary.elevationGainM)).toBeLessThan(1.5);
    // Cuesta arriba el ritmo equivalente en llano (GAP) es más lento que el real
    expect(recomputed.summary.avgGapSPerKm!).toBeGreaterThan(original.summary.avgPaceSPerKm!);

    const clamped = recomputeFromColumns(columns, { gradeClamp: 0.05, gradeWindowM: 200 });
    expect(clamped.streams.columns.grade.every((grade) => Math.abs(grade) <= 0.05 + 1e-9)).toBe(
      true,
    );
    expect(Math.max(...clamped.streams.columns.grade)).toBeCloseTo(0.05, 3);
    expect(clamped.summary.distanceM).toBeCloseTo(original.summary.distanceM, 0);
  });
});

// Guardia de tipos: los best efforts exportados son los mismos que usa el motor
it("exporta computeBestEfforts con la misma firma que usa el orquestador", () => {
  const efforts = computeBestEfforts([0, 400], [0, 100]);
  expect(efforts).toHaveLength(1);
  expect(efforts[0].durationS).toBe(100);
});
