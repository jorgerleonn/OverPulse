import { describe, expect, it } from "vitest";
import { ExistingLookupBodySchema, FitSavePayloadSchema } from "@/lib/fit/payload-schema";

function basePayload() {
  return {
    rowId: "in:0",
    inputId: "in",
    fileName: "rodaje.fit",
    baseName: "rodaje.fit",
    archiveName: null,
    fileHash: "a".repeat(64),
    fileSize: 1234,
    name: "Rodaje",
    sportType: "running",
    startedAt: "2026-12-20T08:00:00.000Z",
    startedAtMs: Date.parse("2026-12-20T08:00:00.000Z"),
    timezone: null,
    summary: {
      elapsedTimeS: 1800,
      movingTimeS: 1700,
      distanceM: 5000,
      elevationGainM: 60,
      elevationLossM: 60,
      minElevM: 600,
      maxElevM: 660,
      avgPaceSPerKm: 340,
      avgGapSPerKm: 335,
      avgSpeedMs: 2.9,
      avgGapSpeedMs: 3,
      avgHr: 150,
      maxHr: 170,
      avgCadence: 170,
      avgPower: null,
      avgStrideM: 1.05,
      trimp: 80,
      rtss: 50,
      aerobicDecouplingPct: 3.2,
    },
    streams: {
      t: [0, 1],
      lat: [40, 40.0001],
      lon: [-3.7, -3.6999],
      dist: [0, 3],
      alt: [600, 601],
      alt_smooth: [600, 600.5],
      vel: [3, 3],
      grade: [0, 0.01],
      gap_pace: [335, 334],
      hr: [150, 151],
      cad: [170, 171],
      pwr: [null, null],
    },
    splits: [],
    bestEfforts: [],
    zones: {},
    gradeDistribution: [],
    bbox: { minLat: 40, maxLat: 40.0001, minLon: -3.7, maxLon: -3.6999 },
    geojson: {
      type: "LineString",
      coordinates: [
        [-3.7, 40],
        [-3.6999, 40.0001],
      ],
    },
    externalId: null,
    metadata: { sourceFormat: "fit" },
    warnings: [],
  };
}

describe("FitSavePayloadSchema", () => {
  it("acepta un payload completo y válido del Web Worker", () => {
    const parsed = FitSavePayloadSchema.safeParse(basePayload());
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.fileHash).toBe("a".repeat(64));
      expect(parsed.data.streams.hr).toEqual([150, 151]);
    }
  });

  it("rechaza propiedades extra, hash inválido y tipos incorrectos", () => {
    expect(FitSavePayloadSchema.safeParse({ ...basePayload(), extra: true }).success).toBe(false);
    expect(FitSavePayloadSchema.safeParse({ ...basePayload(), fileHash: "abc" }).success).toBe(false);
    expect(FitSavePayloadSchema.safeParse({ ...basePayload(), fileSize: 0 }).success).toBe(false);
    expect(
      FitSavePayloadSchema.safeParse({
        ...basePayload(),
        geojson: { type: "Point", coordinates: [-3.7, 40] },
      }).success,
    ).toBe(false);
    expect(
      FitSavePayloadSchema.safeParse({
        ...basePayload(),
        streams: { ...basePayload().streams, hr: [150, "x"] },
      }).success,
    ).toBe(false);
  });

  it("permite actividades sin GPS ni metadatos opcionales", () => {
    const payload = { ...basePayload(), bbox: null, geojson: null, externalId: "12345" };
    const parsed = FitSavePayloadSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
  });
});

describe("ExistingLookupBodySchema", () => {
  it("acepta lotes de hashes/IDs y rechaza hashes mal formados", () => {
    expect(
      ExistingLookupBodySchema.safeParse({
        items: [{ fileHash: "b".repeat(64), externalId: "e1", startedAtMs: 1766217600000 }],
      }).success,
    ).toBe(true);
    expect(
      ExistingLookupBodySchema.safeParse({ items: [{ fileHash: "no-es-hash" }] }).success,
    ).toBe(false);
    expect(ExistingLookupBodySchema.safeParse({ items: "x" }).success).toBe(false);
  });
});
