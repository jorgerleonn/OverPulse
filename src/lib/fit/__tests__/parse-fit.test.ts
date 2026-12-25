import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FitParseError, parseFitBuffer } from "@/lib/fit/parse-fit";
import { buildSyntheticFit } from "@/test-utils/fit-encoder";

const START = new Date("2026-12-20T08:00:00.000Z");

describe("parseFitBuffer (SDK oficial de Garmin + motor)", () => {
  it("parsea un FIT sintético completo y devuelve métricas, geometría y metadatos", () => {
    const fit = buildSyntheticFit({
      start: START,
      durationS: 150,
      speedMps: 3.333,
      localOffsetMinutes: 120,
    });

    const parsed = parseFitBuffer(fit, null, {
      fileName: "rodaje.fit",
      archiveName: "export.zip",
      csvMatched: true,
      stravaExportId: "123456",
    });

    expect(parsed.sportType).toBe("running");
    expect(parsed.name).toBe("Carrera · 20 dic");
    expect(parsed.startedAt).toBe(START.toISOString());
    expect(parsed.startedAtMs).toBe(START.getTime());
    expect(parsed.timezone).toBe("UTC+02:00");
    expect(parsed.warnings).toEqual([]);

    expect(parsed.summary.distanceM).toBeGreaterThan(495);
    expect(parsed.summary.distanceM).toBeLessThan(505);
    expect(parsed.summary.elapsedTimeS).toBe(150);
    expect(parsed.summary.movingTimeS).toBeGreaterThan(149);
    expect(parsed.summary.movingTimeS).toBeLessThanOrEqual(150);
    expect(parsed.summary.avgPaceSPerKm).toBeGreaterThan(295);
    expect(parsed.summary.avgPaceSPerKm).toBeLessThan(305);
    expect(parsed.summary.avgGapSPerKm!).toBeGreaterThan(parsed.summary.avgPaceSPerKm!);
    expect(parsed.summary.elevationGainM).toBeGreaterThan(5);
    expect(parsed.summary.elevationGainM).toBeLessThan(10);
    expect(parsed.summary.avgHr).toBeCloseTo(148, 5);
    expect(parsed.summary.maxHr).toBe(148);
    expect(parsed.summary.avgCadence).toBeCloseTo(178, 5);
    expect(parsed.summary.avgPower).toBeCloseTo(260, 5);
    expect(parsed.summary.trimp).toBeGreaterThan(0);
    expect(parsed.summary.rtss).toBeGreaterThan(0);
    expect(parsed.summary.aerobicDecouplingPct).toBeCloseTo(0, 6);

    expect(parsed.streams.t).toHaveLength(151);
    expect(parsed.streams.t[150]).toBe(150);
    expect(parsed.streams.lat[0]).toBeCloseTo(40.415, 6);
    expect(parsed.streams.lon[0]).toBeCloseTo(-3.677, 6);
    expect(parsed.streams.hr[50]).toBe(148);
    expect(parsed.streams.cad[50]).toBe(178);
    expect(parsed.streams.pwr[50]).toBe(260);
    expect(parsed.streams.grade[100]).toBeGreaterThan(0.01);

    expect(parsed.splits).toHaveLength(1);
    expect(parsed.splits[0].partial).toBe(true);
    expect(parsed.bestEfforts.map((effort) => effort.key)).toEqual(["400m"]);
    expect(parsed.zones.hr).toHaveLength(5);
    expect(parsed.zones.hr[1].percent).toBeCloseTo(100, 6);
    expect(parsed.gradeDistribution).toHaveLength(6);
    expect(parsed.gradeDistribution[3].timePct + parsed.gradeDistribution[2].timePct).toBeGreaterThan(90);

    expect(parsed.geojson?.type).toBe("LineString");
    expect(parsed.geojson?.coordinates.length).toBe(151);
    expect(parsed.bbox).not.toBeNull();
    expect(parsed.bbox!.minLat).toBeCloseTo(40.415, 5);
    expect(parsed.bbox!.maxLat).toBeGreaterThan(parsed.bbox!.minLat);
    expect(parsed.bbox!.maxLon).toBeGreaterThan(parsed.bbox!.minLon);

    expect(parsed.metadata).toMatchObject({
      sourceFormat: "fit",
      originalFileName: "rodaje.fit",
      archiveName: "export.zip",
      fitIntegrityOk: true,
      fitReadErrors: 0,
      fitManufacturer: "garmin",
      fitProduct: 1234,
      csvMatched: true,
      stravaExportId: "123456",
      sportHint: null,
      sessionAscentM: 10,
    });
  });

  it("parsea el archivo de ejemplo público (5 km con GPS, FC y potencia)", () => {
    const samplePath = resolve(process.cwd(), "public", "samples", "demo-run.fit");
    const bytes = new Uint8Array(readFileSync(samplePath));
    const parsed = parseFitBuffer(bytes);

    expect(parsed.sportType).toBe("running");
    expect(parsed.name).toBe("Carrera · 20 dic");
    expect(parsed.startedAt).toBe("2026-12-20T08:00:00.000Z");
    expect(parsed.warnings).toEqual([]);

    expect(parsed.summary.distanceM).toBeGreaterThan(4990);
    expect(parsed.summary.distanceM).toBeLessThan(5005);
    expect(parsed.summary.elapsedTimeS).toBe(1500);
    expect(parsed.summary.movingTimeS).toBeCloseTo(1500, 0);
    expect(parsed.summary.elevationGainM).toBeGreaterThan(60);
    expect(parsed.summary.elevationLossM).toBeGreaterThan(60);
    expect(parsed.summary.avgHr).toBeGreaterThan(140);
    expect(parsed.summary.maxHr).toBeGreaterThan(parsed.summary.avgHr!);
    expect(parsed.summary.trimp).toBeGreaterThan(0);
    expect(parsed.summary.rtss).toBeGreaterThan(0);

    expect(parsed.splits).toHaveLength(5);
    expect(parsed.splits.every((split) => split.partial === false)).toBe(true);
    for (const split of parsed.splits) {
      expect(split.distanceM).toBeCloseTo(1000, 6);
      expect(split.paceSPerKm).toBeCloseTo(300, 1);
      expect(split.avgHr).toBeGreaterThan(110);
      expect(split.avgHr).not.toBeNull();
    }

    expect(parsed.bestEfforts.map((effort) => effort.key)).toEqual([
      "400m",
      "1k",
      "1mi",
      "5k",
    ]);
    const fiveK = parsed.bestEfforts.find((effort) => effort.key === "5k");
    expect(fiveK?.durationS).toBeCloseTo(1500, 0);

    expect(parsed.geojson?.coordinates).toHaveLength(1501);
    expect(parsed.bbox).not.toBeNull();
    expect(parsed.bbox!.minLat).toBeGreaterThan(40.3);
    expect(parsed.bbox!.maxLat).toBeLessThan(40.5);
    expect(parsed.bbox!.minLon).toBeGreaterThan(-3.8);
    expect(parsed.bbox!.maxLon).toBeLessThan(-3.5);

    // Con perfil montañoso, el reparto por pendientes no es todo llano
    expect(parsed.gradeDistribution[2].timePct).toBeLessThan(70);
    expect(parsed.gradeDistribution[2].timePct + parsed.gradeDistribution[3].timePct).toBeGreaterThan(20);
  });

  it("aplica nombre y deporte del CSV cuando el FIT no los trae y avisa de la sesión ausente", () => {
    const fit = buildSyntheticFit({
      start: START,
      durationS: 40,
      includeSession: false,
      includeHr: false,
      includePower: false,
      includeCadence: false,
    });
    const parsed = parseFitBuffer(fit, { minMovingSpeedMs: 0.5 }, {
      fileName: "trail.fit",
      nameHint: "Sesión de trail",
      sportHint: "TrailRun",
    });
    expect(parsed.sportType).toBe("trail_running");
    expect(parsed.name).toBe("Sesión de trail");
    expect(parsed.startedAt).toBe(START.toISOString());
    expect(parsed.warnings.some((warning) => warning.includes("Sin hora de inicio"))).toBe(true);
    expect(parsed.summary.avgHr).toBeNull();
    expect(parsed.summary.trimp).toBeNull();
  });

  it("rechaza archivos que no son FIT, vacíos o sin registros suficientes", () => {
    expect(() => parseFitBuffer(new Uint8Array([1, 2, 3, 4]))).toThrow(FitParseError);
    expect(() => parseFitBuffer(new Uint8Array([1, 2, 3, 4]))).toThrow(/no es un FIT válido/i);
    expect(() => parseFitBuffer(new Uint8Array())).toThrow(FitParseError);

    const singleRecord = buildSyntheticFit({ durationS: 0 });
    expect(() => parseFitBuffer(singleRecord)).toThrow(/suficientes registros/i);
  });
});
