import { describe, expect, it } from "vitest";
import type { HeatmapFeatureCollection } from "@/lib/heatmap";
import { smoothHeatmapCollection, smoothLineCoordinates } from "@/lib/heatmap";

describe("smoothLineCoordinates", () => {
  it("mantiene los extremos y redondea una esquina en L sin salirse del bbox", () => {
    const line: [number, number][] = [
      [-3.7, 40.4],
      [-3.699, 40.4],
      [-3.699, 40.401],
    ];
    const smoothed = smoothLineCoordinates(line, 2);
    expect(smoothed[0]).toEqual(line[0]);
    expect(smoothed[smoothed.length - 1]).toEqual(line[2]);
    // start de curva + 2 muestras + extremo final
    expect(smoothed.length).toBe(5);

    // La esquina original (control) se sustituye por puntos interiores a la curva.
    expect(smoothed.some(([lon, lat]) => lon === -3.699 && lat === 40.4)).toBe(false);
    for (const [lon, lat] of smoothed) {
      expect(lon).toBeGreaterThanOrEqual(-3.7);
      expect(lon).toBeLessThanOrEqual(-3.699);
      expect(lat).toBeGreaterThanOrEqual(40.4);
      expect(lat).toBeLessThanOrEqual(40.401);
    }
  });

  it("convierte una polilínea recta en puntos colineales monótonos", () => {
    const line: [number, number][] = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ];
    const smoothed = smoothLineCoordinates(line, 3);
    expect(smoothed[0]).toEqual([0, 0]);
    expect(smoothed[smoothed.length - 1]).toEqual([3, 0]);
    for (const [lon, lat] of smoothed) {
      expect(lat).toBe(0);
      expect(lon).toBeGreaterThanOrEqual(0);
      expect(lon).toBeLessThanOrEqual(3);
    }
    for (let i = 1; i < smoothed.length; i += 1) {
      expect(smoothed[i][0]).toBeGreaterThanOrEqual(smoothed[i - 1][0]);
    }
  });

  it("no modifica líneas de menos de 3 puntos y devuelve copias", () => {
    const two: [number, number][] = [
      [1, 2],
      [3, 4],
    ];
    const result = smoothLineCoordinates(two);
    expect(result).toEqual(two);
    expect(result).not.toBe(two);
    expect(smoothLineCoordinates([], 2)).toEqual([]);
    expect(smoothLineCoordinates([[1, 2]], 2)).toEqual([[1, 2]]);
  });

  it("descarta puntos duplicados consecutivos y no finitos", () => {
    const withDupes: [number, number][] = [
      [0, 0],
      [0, 0],
      [1, 0],
      [1, 1],
      [1, 1],
    ];
    const smoothed = smoothLineCoordinates(withDupes, 2);
    expect(smoothed[0]).toEqual([0, 0]);
    expect(smoothed[smoothed.length - 1]).toEqual([1, 1]);
    for (const [lon, lat] of smoothed) {
      expect(Number.isFinite(lon)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
    }

    const invalid = [
      [0, 0],
      [Number.NaN, 1],
      [1, 0],
      [2, 1],
    ] as [number, number][];
    const cleaned = smoothLineCoordinates(invalid, 2);
    expect(cleaned[0]).toEqual([0, 0]);
    expect(cleaned[cleaned.length - 1]).toEqual([2, 1]);
  });

  it("limita el redondeo a ~18 m en esquinas entre segmentos largos", () => {
    // ~850 m al este y ~1110 m al norte: la curva no debe ocupar medio tramo.
    const line: [number, number][] = [
      [-3.7, 40.4],
      [-3.69, 40.4],
      [-3.69, 40.41],
    ];
    const smoothed = smoothLineCoordinates(line, 2);
    expect(smoothed[0]).toEqual(line[0]);
    expect(smoothed[smoothed.length - 1]).toEqual([-3.69, 40.41]);
    // Primer punto tras el inicio = inicio de la curva, a ~18 m de la esquina.
    const [startLon] = smoothed[1];
    expect(startLon).toBeGreaterThan(-3.6905);
    expect(startLon).toBeLessThan(-3.69);
    // Y todos los puntos de la curva siguen cerca de la esquina.
    for (const [lon, lat] of smoothed.slice(1, -1)) {
      expect(lon).toBeGreaterThan(-3.691);
      expect(lat).toBeLessThan(40.4005);
    }
  });

  it("acepta samples=1 como salida sin duplicar la esquina", () => {
    const line: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    expect(smoothLineCoordinates(line, 1)).toEqual(line);
  });
});

describe("smoothHeatmapCollection", () => {
  it("suaviza todas las LineString y conserva id, propiedades y features vacías", () => {
    const collection: HeatmapFeatureCollection = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "a",
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 0],
              [1, 0],
              [1, 1],
            ],
          },
          properties: {
            id: "a",
            name: "Ruta",
            sport_type: "running",
            started_at: "2026-12-20T08:00:00.000Z",
            distance_m: 5000,
            elevation_gain_m: 50,
          },
        },
      ],
    };
    const smoothed = smoothHeatmapCollection(collection);
    expect(smoothed).not.toBe(collection);
    expect(smoothed.features[0].id).toBe("a");
    expect(smoothed.features[0].properties).toBe(collection.features[0].properties);
    expect(smoothed.features[0].geometry.coordinates.length).toBeGreaterThan(
      collection.features[0].geometry.coordinates.length,
    );

    expect(smoothHeatmapCollection({ type: "FeatureCollection", features: [] })).toEqual({
      type: "FeatureCollection",
      features: [],
    });
  });
});
