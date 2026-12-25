import { describe, expect, it } from "vitest";
import {
  addUtcDays,
  buildDistanceSeries,
  buildLineStringGeoJson,
  computeBbox,
  computeMovingTime,
  computeTimeWeights,
  computeVelocitySeries,
  cumulativeGpsDistance,
  diffUtcDays,
  elevationGainLossHysteresis,
  haversineMeters,
  interpolateLinear,
  lowerBound,
  mean,
  median,
  normalizeRawPoints,
  quantile,
  smoothCentered,
  toUtcDateKey,
} from "@/lib/analytics";

const METERS_PER_DEG_LAT = 111_195.08;
const latAt = (base: number, metersNorth: number) => base + metersNorth / METERS_PER_DEG_LAT;

describe("matemáticas auxiliares", () => {
  it("lowerBound encuentra el primer valor >= target", () => {
    expect(lowerBound([1, 3, 3, 5], 3)).toBe(1);
    expect(lowerBound([1, 3, 3, 5], 4)).toBe(3);
    expect(lowerBound([1, 3, 3, 5], 6)).toBe(4);
    expect(lowerBound([], 1)).toBe(0);
  });

  it("interpolateLinear interpola, respeta bordes y devuelve null fuera de rango", () => {
    expect(interpolateLinear([0, 10, 20], [0, 100, 200], 15)).toBe(150);
    expect(interpolateLinear([0, 10, 20], [0, 100, 200], 20)).toBe(200);
    expect(interpolateLinear([0, 10, 20], [0, 100, 200], -1)).toBeNull();
    expect(interpolateLinear([0, 10, 20], [0, 100, 200], 21)).toBeNull();
    expect(interpolateLinear([], [], 1)).toBeNull();
    expect(interpolateLinear([0, 0, 1], [0, 100, 200], 0.5)).toBe(150);
  });

  it("mean, median y quantile ignoran valores no finitos y no mutan la entrada", () => {
    const values = [4, 1, 3, 2];
    expect(mean(values)).toBe(2.5);
    expect(mean([])).toBeNull();
    expect(median(values)).toBe(2.5);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
    expect(quantile(values, 0.5)).toBe(2.5);
    expect(quantile([10], 0.9)).toBe(10);
    expect(quantile([], 0.5)).toBeNull();
    expect(values).toEqual([4, 1, 3, 2]);
  });

  it("trabaja con claves de fecha UTC sin depender de la zona horaria", () => {
    expect(toUtcDateKey("2026-03-01T23:30:00-05:00")).toBe("2026-03-02");
    expect(toUtcDateKey("no-es-fecha")).toBe("");
    expect(addUtcDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addUtcDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffUtcDays("2026-01-01", "2026-01-10")).toBe(9);
  });
});

describe("geografía", () => {
  it("Haversine: distancia conocida, simetría y entradas inválidas", () => {
    expect(haversineMeters(0, 0, 0, 0)).toBe(0);
    expect(haversineMeters(0, 0, 1, 0)).toBeCloseTo(111_195.08, 1);
    expect(haversineMeters(40, -3.7, 41, -3.7)).toBeCloseTo(
      haversineMeters(41, -3.7, 40, -3.7),
      6,
    );
    expect(haversineMeters(95, 0, 0, 0)).toBe(0);
  });

  it("ignora saltos GPS con velocidad imposible pero conserva los tramos válidos", () => {
    const t = [0, 10, 20, 30];
    const lat = [40, latAt(40, 10), latAt(40, 210), latAt(40, 240)];
    const lon = [-3.7, -3.7, -3.7, -3.7];
    const { cumulative, segmentMeters } = cumulativeGpsDistance(t, lat, lon, 12);

    expect(segmentMeters[0]).toBe(0);
    expect(segmentMeters[1]).toBeCloseTo(10, 1);
    expect(segmentMeters[2]).toBe(0); // 200 m en 10 s = 20 m/s > 12
    expect(segmentMeters[3]).toBeCloseTo(30, 1);
    expect(cumulative[1]).toBeCloseTo(10, 1);
    expect(cumulative[2]).toBeCloseTo(10, 1);
    expect(cumulative[3]).toBeCloseTo(40, 1);
  });

  it("computeBbox solo considera coordenadas válidas", () => {
    expect(computeBbox([40, null, 41, 39], [-3, null, -4, -2])).toEqual({
      minLat: 39,
      maxLat: 41,
      minLon: -4,
      maxLon: -2,
    });
    expect(computeBbox([40, null], [-3, null])).toBeNull();
    expect(computeBbox([95, 40], [0, -3])).toBeNull();
  });

  it("construye GeoJSON LineString [lon, lat] omitiendo inválidos y duplicados", () => {
    const line = buildLineStringGeoJson(
      [40, 40, 40, 95],
      [-3, -3, -2, 0],
    );
    expect(line).toEqual({
      type: "LineString",
      coordinates: [
        [-3, 40],
        [-2, 40],
      ],
    });

    const decimated = buildLineStringGeoJson([40, 41, 42, 43], [-3, -2, -1, 0], {
      maxPoints: 2,
    });
    expect(decimated?.coordinates).toEqual([
      [-3, 40],
      [0, 43],
    ]);

    expect(buildLineStringGeoJson([40], [-3])).toBeNull();
    expect(buildLineStringGeoJson([40, 95], [-3, 0])).toBeNull();
  });
});

describe("normalización y distancia", () => {
  it("normaliza puntos: ordena por tiempo, hace t relativo y sanea columnas", () => {
    const points = [
      { t: 100, lat: 40, lon: -3, dist: 10, alt: 600, hr: 150, cad: 170, pwr: 250 },
      { t: 99, lat: 95, lon: -3, dist: -1, alt: 599, hr: -2, cad: -1, pwr: -5 },
      { t: Number.NaN, lat: 40, lon: -3 },
      { t: 101, lat: 40, lon: null, dist: 16, alt: 601, hr: 0, cad: 172, pwr: 260 },
    ];
    const raw = normalizeRawPoints(points);
    expect(raw.t).toEqual([0, 1, 2]);
    expect(raw.lat).toEqual([null, 40, null]);
    expect(raw.lon).toEqual([null, -3, null]);
    expect(raw.distRaw).toEqual([null, 10, 16]);
    expect(raw.alt).toEqual([599, 600, 601]);
    expect(raw.hr).toEqual([null, 150, null]);
    expect(raw.cad).toEqual([null, 170, 172]);
    expect(raw.pwr).toEqual([null, 250, 260]);

    expect(normalizeRawPoints([])).toEqual({
      t: [],
      lat: [],
      lon: [],
      distRaw: [],
      alt: [],
      hr: [],
      cad: [],
      pwr: [],
      speed: [],
    });
  });

  it("usa la distancia del dispositivo normalizada y rellena huecos con GPS", () => {
    const t = [0, 1, 2, 3];
    const lat = [40, latAt(40, 3), latAt(40, 6), latAt(40, 9)];
    const lon = [-3.7, -3.7, -3.7, -3.7];
    const device = buildDistanceSeries(t, lat, lon, [10, 13, null, 19]);
    expect(device.usedDeviceDistance).toBe(true);
    [0, 3, 6, 9].forEach((expected, index) => {
      expect(device.dist[index]).toBeCloseTo(expected, 6);
    });

    const fallback = buildDistanceSeries(t, lat, lon, [null, null, null, null]);
    expect(fallback.usedDeviceDistance).toBe(false);
    expect(fallback.dist[3]).toBeCloseTo(9, 3);

    const single = buildDistanceSeries([0], [40], [-3.7], [null]);
    expect(single.dist).toEqual([0]);
    expect(buildDistanceSeries([], [], [], []).dist).toEqual([]);
  });
});

describe("velocidad, pesos temporales y movimiento", () => {
  it("velocidad constante de 3 m/s se conserva tras el suavizado", () => {
    const t = [0, 1, 2, 3, 4, 5];
    const dist = [0, 3, 6, 9, 12, 15];
    const vel = computeVelocitySeries(t, dist);
    expect(vel).toHaveLength(6);
    for (const value of vel) expect(value).toBeCloseTo(3, 6);
  });

  it("una parada reduce la velocidad suavizada y un salto GPS no genera picos", () => {
    const stopped = computeVelocitySeries(
      [0, 1, 2, 3, 4, 5, 6, 7],
      [0, 3, 6, 6, 6, 6, 6, 6],
    );
    expect(stopped[0]).toBeCloseTo(2, 6);
    expect(stopped[2]).toBeCloseTo(1.2, 6);
    expect(stopped[6]).toBeLessThan(0.8);
    expect(stopped[7]).toBe(0);

    const jump = computeVelocitySeries(
      [0, 1, 2, 3, 4, 5, 6],
      [0, 3, 6, 106, 109, 112, 115],
    );
    for (const value of jump) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeLessThanOrEqual(12);
    }
    // El segmento saltado se excluye también del denominador temporal
    expect(jump[0]).toBeCloseTo(3, 6);
    expect(computeVelocitySeries([0], [0])).toEqual([0]);
  });

  it("calcula pesos trapezoidales y tiempo en movimiento", () => {
    expect(computeTimeWeights([0, 1, 2, 3])).toEqual([0.5, 1, 1, 0.5]);
    expect(computeTimeWeights([0, 0, 1, 2])).toEqual([0, 0.5, 1, 0.5]);
    expect(computeTimeWeights([0])).toEqual([0]);

    const weights = [0.5, 1, 1, 0.5];
    expect(computeMovingTime([true, true, true, true], weights)).toBe(3);
    expect(computeMovingTime([true, false, true, false], weights)).toBe(1.5);
    expect(computeMovingTime([], [])).toBe(0);
  });
});

describe("suavizado de elevación e histéresis", () => {
  it("la media móvil centrada respeta la ventana y los huecos", () => {
    const values = [10, null, 20, 30, 40, null, null, 50];
    expect(smoothCentered(values, 3)).toEqual([10, 15, 25, 30, 35, 40, 50, 50]);
    // Ventana par -> se convierte en impar (5, radio 2)
    expect(smoothCentered(values, 4)).toEqual([15, 20, 25, 30, 30, 40, 45, 50]);
    expect(smoothCentered(values, 1)).toEqual(values);
    expect(smoothCentered([], 5)).toEqual([]);
    expect(smoothCentered([null, null], 5)).toEqual([null, null]);
  });

  it("D+ / D- con histéresis evita acumular ruido", () => {
    const values = [100, 101, 99.5, 102, 99, 100, 98];

    const filtered = elevationGainLossHysteresis(values, 2);
    expect(filtered.gainM).toBeCloseTo(2, 9);
    expect(filtered.lossM).toBeCloseTo(3, 9);
    expect(filtered.cumulativeGainM).toEqual([0, 0, 0, 2, 2, 2, 2]);
    expect(filtered.cumulativeLossM).toEqual([0, 0, 0, 0, 3, 3, 3]);

    const raw = elevationGainLossHysteresis(values, 0);
    expect(raw.gainM).toBeCloseTo(4.5, 9);
    expect(raw.lossM).toBeCloseTo(6.5, 9);
  });

  it("maneja huecos y umbral de histéresis en el límite exacto", () => {
    const withNulls = elevationGainLossHysteresis([null, 100, null, 103, null, 100.5], 2);
    expect(withNulls.gainM).toBe(3);
    expect(withNulls.lossM).toBe(2.5);

    const exact = elevationGainLossHysteresis([100, 102, 100], 2);
    expect(exact.gainM).toBe(2);
    expect(exact.lossM).toBe(2);

    expect(elevationGainLossHysteresis([null, null], 2).gainM).toBe(0);
    expect(elevationGainLossHysteresis([], 2).gainM).toBe(0);
  });
});
