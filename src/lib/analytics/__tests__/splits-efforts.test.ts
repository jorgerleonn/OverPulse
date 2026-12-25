import { describe, expect, it } from "vitest";
import {
  computeBestEfforts,
  computeSplits,
  KM,
  MILE,
  timeAtDistance,
  type SplitsInput,
} from "@/lib/analytics";

/** Stream uniforme a `speedMs` con muestras cada `dt` segundos. */
function uniformRun(options: {
  distanceM: number;
  speedMs?: number;
  dt?: number;
  gapSpeedMs?: number;
  hr?: number | null;
  cad?: number | null;
  pwr?: number | null;
}): SplitsInput & { total: number } {
  const speed = options.speedMs ?? 3;
  const dt = options.dt ?? 1;
  const intervals = Math.round(options.distanceM / (speed * dt));
  const n = intervals + 1;
  const t: number[] = [];
  const dist: number[] = [];
  for (let i = 0; i < n; i += 1) {
    t.push(i * dt);
    dist.push(i * speed * dt);
  }
  return {
    t,
    dist,
    moving: new Array<boolean>(n).fill(true),
    gapSpeed: new Array<number>(n).fill(options.gapSpeedMs ?? speed),
    hr: new Array<number | null>(n).fill(options.hr === undefined ? 150 : options.hr),
    cad: new Array<number | null>(n).fill(options.cad === undefined ? 180 : options.cad),
    pwr: new Array<number | null>(n).fill(options.pwr === undefined ? 250 : options.pwr),
    cumulativeGainM: dist.map((d) => d * 0.01),
    cumulativeLossM: new Array<number>(n).fill(0),
    total: n > 0 ? dist[n - 1] : 0,
  };
}

describe("splits automáticos por distancia acumulada", () => {
  it("genera splits de 1 km exactos e integra tiempo, GAP, desnivel, FC, cadencia y potencia", () => {
    const input = uniformRun({ distanceM: 1500, speedMs: 3 });
    const splits = computeSplits(input, KM);

    expect(splits).toHaveLength(2);

    const first = splits[0];
    expect(first.index).toBe(1);
    expect(first.startDistanceM).toBe(0);
    expect(first.endDistanceM).toBe(1000);
    expect(first.distanceM).toBeCloseTo(1000, 9);
    expect(first.elapsedTimeS).toBeCloseTo(1000 / 3, 6);
    expect(first.movingTimeS).toBeCloseTo(1000 / 3, 6);
    expect(first.paceSPerKm).toBeCloseTo(1000 / 3, 6);
    expect(first.gapSPerKm).toBeCloseTo(1000 / 3, 6);
    expect(first.elevGainM).toBeCloseTo(10, 9);
    expect(first.elevLossM).toBe(0);
    expect(first.avgHr).toBeCloseTo(150, 9);
    expect(first.maxHr).toBe(150);
    expect(first.avgCadence).toBeCloseTo(180, 9);
    expect(first.avgPower).toBeCloseTo(250, 9);
    expect(first.partial).toBe(false);

    const partial = splits[1];
    expect(partial.index).toBe(2);
    expect(partial.startDistanceM).toBe(1000);
    expect(partial.endDistanceM).toBe(1500);
    expect(partial.distanceM).toBeCloseTo(500, 9);
    expect(partial.elapsedTimeS).toBeCloseTo(500 / 3, 6);
    expect(partial.paceSPerKm).toBeCloseTo(1000 / 3, 6);
    expect(partial.elevGainM).toBeCloseTo(5, 9);
    expect(partial.partial).toBe(true);
  });

  it("omite el resto final si es menor que partialMinM", () => {
    const splits = computeSplits(uniformRun({ distanceM: 1005, speedMs: 3 }), KM);
    expect(splits).toHaveLength(1);
    expect(splits[0].endDistanceM).toBeCloseTo(1000, 9);
    expect(splits[0].partial).toBe(false);
  });

  it("incluye un único split parcial cuando la actividad no llega a la unidad", () => {
    const splits = computeSplits(uniformRun({ distanceM: 500, speedMs: 4 }), KM);
    expect(splits).toHaveLength(1);
    expect(splits[0].distanceM).toBeCloseTo(500, 9);
    expect(splits[0].endDistanceM).toBeCloseTo(500, 9);
    expect(splits[0].partial).toBe(true);
    expect(splits[0].paceSPerKm).toBeCloseTo(250, 6);
  });

  it("devuelve vacío si la distancia es demasiado corta o los datos no son válidos", () => {
    expect(computeSplits(uniformRun({ distanceM: 5, speedMs: 1 }), KM)).toEqual([]);
    expect(computeSplits(uniformRun({ distanceM: 500 }), 0)).toEqual([]);
    expect(computeSplits(uniformRun({ distanceM: 500 }), -100)).toEqual([]);
    expect(
      computeSplits(
        {
          ...uniformRun({ distanceM: 100 }),
          t: [0],
          dist: [0],
          moving: [true],
          gapSpeed: [0],
          hr: [null],
          cad: [null],
          pwr: [null],
          cumulativeGainM: [0],
          cumulativeLossM: [0],
        },
        KM,
      ),
    ).toEqual([]);
    const zero = uniformRun({ distanceM: 100 });
    expect(computeSplits({ ...zero, dist: zero.dist.map(() => 0) }, KM)).toEqual([]);
  });

  it("usa millas cuando se solicita (1 mi = 1609.344 m)", () => {
    const splits = computeSplits(uniformRun({ distanceM: 2000, speedMs: 4 }), MILE);
    expect(splits).toHaveLength(2);
    expect(splits[0].distanceM).toBeCloseTo(1609.344, 6);
    expect(splits[0].paceSPerKm).toBeCloseTo(250, 6);
    expect(splits[0].partial).toBe(false);
    expect(splits[1].distanceM).toBeCloseTo(390.656, 6);
    expect(splits[1].index).toBe(2);
    expect(splits[1].partial).toBe(true);
  });

  it("pondera por tiempo cuando el ritmo cambia y respeta GAP y nulos", () => {
    const t: number[] = [];
    const dist: number[] = [];
    const hr: (number | null)[] = [];
    const n = 301;
    t.push(0);
    dist.push(0);
    hr.push(140);
    for (let i = 1; i <= 200; i += 1) {
      t.push(i);
      dist.push(i * 2.5);
      hr.push(140);
    }
    for (let i = 1; i <= 100; i += 1) {
      t.push(200 + i);
      dist.push(500 + i * 5);
      hr.push(160);
    }

    const input: SplitsInput = {
      t,
      dist,
      moving: new Array<boolean>(n).fill(true),
      gapSpeed: new Array<number>(n).fill(4),
      hr,
      cad: new Array<number | null>(n).fill(null),
      pwr: new Array<number | null>(n).fill(250),
      cumulativeGainM: Array.from({ length: n }, (_, i) => i),
      cumulativeLossM: Array.from({ length: n }, (_, i) => i * 0.5),
    };

    const splits = computeSplits(input, KM);
    expect(splits).toHaveLength(1);
    const split = splits[0];
    expect(split.elapsedTimeS).toBeCloseTo(300, 9);
    expect(split.paceSPerKm).toBeCloseTo(300, 6);
    expect(split.gapSPerKm).toBeCloseTo(250, 6);
    expect(split.elevGainM).toBeCloseTo(300, 9);
    expect(split.elevLossM).toBeCloseTo(150, 9);
    expect(split.avgHr).toBeCloseTo((140 * 200 + 160 * 100) / 300, 0);
    expect(split.maxHr).toBe(160);
    expect(split.avgCadence).toBeNull();
    expect(split.avgPower).toBeCloseTo(250, 9);
  });
});

describe("best efforts en ventana deslizante", () => {
  it("timeAtDistance interpola y respeta los extremos", () => {
    const dist = [0, 100, 200, 300];
    const t = [0, 10, 30, 60];
    expect(timeAtDistance(dist, t, 0)).toBe(0);
    expect(timeAtDistance(dist, t, 150)).toBe(20);
    expect(timeAtDistance(dist, t, 50)).toBe(5);
    expect(timeAtDistance(dist, t, 300)).toBe(60);
    expect(timeAtDistance(dist, t, 500)).toBe(60);
    expect(timeAtDistance([], [], 10)).toBeNull();
    expect(timeAtDistance([0, 100, 100, 200], [0, 10, 15, 30], 150)).toBe(22.5);
    expect(timeAtDistance([0, 100, 100, 200], [0, 10, 15, 30], 100)).toBe(10);
  });

  it("con ritmo constante de 3 m/s solo existe el best effort de 400 m en 600 m", () => {
    const input = uniformRun({ distanceM: 600, speedMs: 3 });
    const efforts = computeBestEfforts(input.dist, input.t);
    expect(efforts).toHaveLength(1);
    expect(efforts[0].key).toBe("400m");
    expect(efforts[0].label).toBe("400 m");
    expect(efforts[0].durationS).toBeCloseTo(400 / 3, 9);
    expect(efforts[0].paceSPerKm).toBeCloseTo(1000 / 3, 9);
    expect(efforts[0].startDistanceM).toBeCloseTo(0, 9);
    expect(efforts[0].endDistanceM).toBeCloseTo(400, 9);
  });

  it("encuentra la ventana rápida intermedia (400 m) y el 1 km completo", () => {
    const t: number[] = [0];
    const dist: number[] = [0];
    let elapsed = 0;
    let distance = 0;
    const addPhase = (meters: number, intervals: number) => {
      for (let i = 0; i < intervals; i += 1) {
        elapsed += 1;
        distance += meters;
        t.push(elapsed);
        dist.push(distance);
      }
    };
    addPhase(2.5, 80); // 0-200 m a 2.5 m/s
    addPhase(5, 80); // 200-600 m a 5 m/s
    addPhase(2.5, 160); // 600-1000 m a 2.5 m/s

    const efforts = computeBestEfforts(dist, t);
    expect(efforts.map((effort) => effort.key)).toEqual(["400m", "1k"]);

    const fast400 = efforts[0];
    expect(fast400.durationS).toBeCloseTo(80, 9);
    expect(fast400.paceSPerKm).toBeCloseTo(200, 9);
    expect(fast400.startDistanceM).toBeCloseTo(200, 9);
    expect(fast400.endDistanceM).toBeCloseTo(600, 9);

    const oneK = efforts[1];
    expect(oneK.durationS).toBeCloseTo(320, 9);
    expect(oneK.paceSPerKm).toBeCloseTo(320, 9);
    expect(oneK.startDistanceM).toBe(0);
    expect(oneK.endDistanceM).toBeCloseTo(1000, 9);
  });

  it("interpola ambos bordes de la ventana cuando el óptimo cruza muestras", () => {
    // 800 m a 3 m/s + 800 m a 5 m/s
    const dist = [0, 800, 1600];
    const t = [0, 800 / 3, 800 / 3 + 160];
    const byKey = new Map(computeBestEfforts(dist, t).map((effort) => [effort.key, effort]));

    const fast400 = byKey.get("400m");
    expect(fast400).toBeDefined();
    expect(fast400!.durationS).toBeCloseTo(80, 9);
    expect(fast400!.startDistanceM).toBeCloseTo(800, 9);
    expect(fast400!.endDistanceM).toBeCloseTo(1200, 9);

    const oneK = byKey.get("1k");
    expect(oneK).toBeDefined();
    // Empieza a 600 m (interpolado) y termina a 1600 m: 200 m lentos + 800 m rápidos
    expect(oneK!.durationS).toBeCloseTo(200 / 3 + 160, 9);
    expect(oneK!.paceSPerKm).toBeCloseTo(226.6666667, 6);
    expect(oneK!.startDistanceM).toBeCloseTo(600, 9);
    expect(oneK!.endDistanceM).toBeCloseTo(1600, 9);

    expect(byKey.has("1mi")).toBe(false);
  });

  it("devuelve lista vacía sin distancia suficiente", () => {
    expect(computeBestEfforts([], [])).toEqual([]);
    expect(computeBestEfforts([0], [0])).toEqual([]);
    expect(computeBestEfforts([0, 300], [0, 60])).toEqual([]);
  });
});
