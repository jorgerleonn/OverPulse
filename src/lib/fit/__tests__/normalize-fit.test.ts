import { describe, expect, it } from "vitest";
import {
  familyFromSportType,
  fitValueToEpochMs,
  normalizeCadence,
  normalizeFitMessages,
  normalizeFitSport,
  normalizeSportType,
  type FitMessagesLike,
} from "@/lib/fit/normalize-fit";

const START = new Date("2026-12-20T08:00:00.000Z");
const SEMI = 2_147_483_648 / 180; // grados → semicírculos

const latSemi = (deg: number) => Math.round(deg * SEMI);
const lonSemi = (deg: number) => Math.round(deg * SEMI);

describe("normalización de deportes", () => {
  it("mapea etiquetas de Strava/FIT y códigos numéricos al tipo canónico", () => {
    expect(normalizeSportType("Run")).toBe("running");
    expect(normalizeSportType("running")).toBe("running");
    expect(normalizeSportType("TrailRun")).toBe("trail_running");
    expect(normalizeSportType("VirtualRun")).toBe("treadmill_running");
    expect(normalizeSportType("TrackRun")).toBe("track_running");
    expect(normalizeSportType("Indoor Running")).toBe("treadmill_running");
    expect(normalizeSportType("Ride")).toBe("cycling");
    expect(normalizeSportType("EBikeRide")).toBe("cycling");
    expect(normalizeSportType("MountainBikeRide")).toBe("mountain_biking");
    expect(normalizeSportType("GravelRide")).toBe("gravel_cycling");
    expect(normalizeSportType("Swim")).toBe("swimming");
    expect(normalizeSportType("Walk")).toBe("walking");
    expect(normalizeSportType("Hike")).toBe("hiking");
    expect(normalizeSportType("Correr")).toBe("running");
    expect(normalizeSportType("Ciclismo")).toBe("cycling");
    expect(normalizeSportType("Trail")).toBe("trail_running");
    expect(normalizeSportType("WeightTraining")).toBe("weighttraining");
    expect(normalizeSportType("")).toBe("other");
    expect(normalizeSportType(null)).toBe("other");
    expect(normalizeSportType("generic")).toBe("other");

    expect(normalizeSportType(1)).toBe("running");
    expect(normalizeSportType(2)).toBe("cycling");
    expect(normalizeSportType(5)).toBe("swimming");
    expect(normalizeSportType(11)).toBe("walking");
    expect(normalizeSportType(17)).toBe("hiking");
    expect(normalizeSportType(0)).toBe("other");
    expect(normalizeSportType(99)).toBe("other");
  });

  it("resuelve deporte + subdeporte y aplica la pista externa cuando falta", () => {
    expect(normalizeFitSport("running", "street")).toEqual({ sportType: "running", family: "run" });
    expect(normalizeFitSport("running", "trail")).toEqual({ sportType: "trail_running", family: "run" });
    expect(normalizeFitSport(1, 3)).toEqual({ sportType: "trail_running", family: "run" });
    expect(normalizeFitSport(1, "treadmill")).toEqual({ sportType: "treadmill_running", family: "run" });
    expect(normalizeFitSport(1, 1)).toEqual({ sportType: "treadmill_running", family: "run" });
    expect(normalizeFitSport(1, 4)).toEqual({ sportType: "track_running", family: "run" });
    expect(normalizeFitSport("running", "track")).toEqual({ sportType: "track_running", family: "run" });
    expect(normalizeFitSport("generic", "generic", "TrailRun")).toEqual({
      sportType: "trail_running",
      family: "run",
    });
    expect(normalizeFitSport(undefined, undefined, "Run")).toEqual({
      sportType: "running",
      family: "run",
    });
    expect(normalizeFitSport("cycling", "mountain")).toEqual({
      sportType: "mountain_biking",
      family: "ride",
    });
    expect(normalizeFitSport(2, 8)).toEqual({ sportType: "mountain_biking", family: "ride" });
    expect(normalizeFitSport("generic", "gravel", "Ride")).toEqual({
      sportType: "gravel_cycling",
      family: "ride",
    });
    expect(normalizeFitSport("cycling", "road")).toEqual({ sportType: "cycling", family: "ride" });
    expect(normalizeFitSport("swimming", "lap_swimming")).toEqual({
      sportType: "swimming",
      family: "swim",
    });
    expect(normalizeFitSport(undefined, undefined, undefined)).toEqual({
      sportType: "other",
      family: "other",
    });
    expect(familyFromSportType("trail_running")).toBe("run");
    expect(familyFromSportType("mountain_biking")).toBe("ride");
    expect(familyFromSportType("open_water_swimming")).toBe("swim");
    expect(familyFromSportType("power_walking")).toBe("walk");
    expect(familyFromSportType("hiking")).toBe("hike");
    expect(familyFromSportType("yoga")).toBe("other");
  });

  it("normaliza cadencia: running de zancadas/min a pasos/min sin duplicar si ya es spm", () => {
    expect(normalizeCadence(89, null, "run")).toBe(178);
    expect(normalizeCadence(89, 64, "run")).toBe(179);
    expect(normalizeCadence(175, null, "run")).toBe(175);
    expect(normalizeCadence(0, null, "run")).toBe(0);
    expect(normalizeCadence(90, null, "ride")).toBe(90);
    expect(normalizeCadence(null, null, "run")).toBeNull();
    expect(normalizeCadence("x", null, "run")).toBeNull();
    expect(normalizeCadence(-5, null, "run")).toBeNull();
  });
});

describe("conversión de timestamps FIT", () => {
  it("acepta Date, ISO, segundos epoch FIT y milisegundos", () => {
    expect(fitValueToEpochMs(START)).toBe(START.getTime());
    expect(fitValueToEpochMs("2026-12-20T08:00:00.000Z")).toBe(START.getTime());
    expect(fitValueToEpochMs(0)).toBe(631_065_600_000);
    expect(fitValueToEpochMs(3600)).toBe(631_065_600_000 + 3_600_000);
    expect(fitValueToEpochMs(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(fitValueToEpochMs(new Date("invalid"))).toBeNull();
    expect(fitValueToEpochMs("no-es-fecha")).toBeNull();
    expect(fitValueToEpochMs(null)).toBeNull();
  });
});

describe("normalizeFitMessages", () => {
  const baseMessages: FitMessagesLike = {
    fileIdMesgs: [
      {
        type: "activity",
        manufacturer: "garmin",
        product: 1234,
        garminProduct: 1234,
        timeCreated: START,
        productName: "Forerunner 265",
      },
    ],
    sessionMesgs: [
      {
        timestamp: new Date(START.getTime() + 120_000),
        startTime: START,
        sport: "running",
        subSport: "street",
        totalElapsedTime: 120,
        totalTimerTime: 110,
        totalDistance: 500,
        totalAscent: 12,
        totalDescent: 4,
        avgHeartRate: 148,
        maxHeartRate: 170,
        avgRunningCadence: 89,
        avgPower: 260,
        totalCalories: 88,
      },
    ],
    activityMesgs: [
      {
        timestamp: new Date(START.getTime() + 120_000),
        localTimestamp: new Date(START.getTime() + 120_000 + 2 * 3_600_000),
        totalTimerTime: 110,
      },
    ],
    recordMesgs: [
      {
        timestamp: START,
        positionLat: latSemi(40.415),
        positionLong: lonSemi(-3.677),
        altitude: 615,
        enhancedAltitude: 620.5,
        distance: 0,
        speed: 3,
        enhancedSpeed: 3.4,
        heartRate: 150,
        cadence: 89,
        fractionalCadence: 64,
        power: 270,
      },
      {
        timestamp: new Date(START.getTime() + 1000),
        positionLat: latSemi(40.415009),
        positionLong: lonSemi(-3.676987),
        altitude: 616,
        enhancedAltitude: 621,
        distance: 3.4,
        enhancedSpeed: 3.4,
        heartRate: 151,
        cadence: 90,
        fractionalCadence: 0,
        power: 275,
      },
      {
        // Registro sin datos útiles: se descarta
        timestamp: new Date(START.getTime() + 2000),
        heartRate: 0,
        power: -5,
        positionLat: 3_000_000_000,
        positionLong: 3_000_000_000,
      },
    ],
  };

  it("normaliza puntos, deporte, sesión, timezone y metadatos", () => {
    const result = normalizeFitMessages(baseMessages, { nameHint: "  Rodaje del Retiro  " });
    expect(result.sportType).toBe("running");
    expect(result.family).toBe("run");
    expect(result.startedAt).toBe(START.toISOString());
    expect(result.startedAtMs).toBe(START.getTime());
    expect(result.timezone).toBe("UTC+02:00");
    expect(result.nameHint).toBe("Rodaje del Retiro");
    expect(result.warnings).toEqual([]);

    expect(result.points).toHaveLength(2);
    const [p0, p1] = result.points;
    expect(p0.t).toBe(0);
    expect(p1.t).toBe(1);
    expect(p0.lat).toBeCloseTo(40.415, 6);
    expect(p0.lon).toBeCloseTo(-3.677, 6);
    expect(p0.alt).toBe(620.5); // prefiere enhancedAltitude
    expect(p1.alt).toBe(621);
    expect(p0.dist).toBe(0);
    expect(p1.dist).toBe(3.4);
    expect(p0.hr).toBe(150);
    expect(p1.hr).toBe(151);
    expect(p0.cad).toBe(179); // (89 + 64/128) * 2
    expect(p1.cad).toBe(180);
    expect(p0.pwr).toBe(270);
    expect(p1.pwr).toBe(275);
    expect(p0.speed).toBe(3.4);

    expect(result.sessionMetrics).toEqual({
      elapsedTimeS: 120,
      timerTimeS: 110,
      totalDistanceM: 500,
      totalAscentM: 12,
      totalDescentM: 4,
      avgSpeedMs: null,
      avgHr: 148,
      maxHr: 170,
      avgCadence: 178,
      avgPower: 260,
      totalCalories: 88,
    });

    expect(result.metadata).toMatchObject({
      fitFileType: "activity",
      fitManufacturer: "garmin",
      fitProduct: 1234,
      fitProductName: "Forerunner 265",
      sportRaw: "running",
      sessionElapsedTimeS: 120,
      sessionAscentM: 12,
    });
  });

  it("interpola timestamps ausentes hacia delante y hacia atrás a 1 Hz", () => {
    const messages: FitMessagesLike = {
      recordMesgs: [
        { heartRate: 150 },
        { timestamp: new Date(START.getTime() + 10_000), heartRate: 151 },
        { heartRate: 152 },
      ],
    };
    const result = normalizeFitMessages(messages);
    expect(result.points.map((point) => point.t)).toEqual([0, 1, 2]);
    expect(result.points.map((point) => point.hr)).toEqual([150, 151, 152]);
    expect(result.startedAtMs).toBe(START.getTime() + 10_000);
    expect(result.warnings.some((warning) => warning.includes("2 registros sin timestamp"))).toBe(true);
  });

  it("asume 1 Hz si ningún registro trae timestamp y usa la fecha de respaldo", () => {
    const fallback = "2026-01-01T00:00:00.000Z";
    const result = normalizeFitMessages(
      { recordMesgs: [{ heartRate: 150 }, { heartRate: 151 }] },
      { fallbackStartedAt: fallback },
    );
    expect(result.startedAt).toBe(fallback);
    expect(result.points.map((point) => point.t)).toEqual([0, 1]);
    expect(result.warnings.some((warning) => warning.includes("1 Hz"))).toBe(true);
  });

  it("ajusta timestamps no monótonos para mantener el orden", () => {
    const result = normalizeFitMessages({
      recordMesgs: [
        { timestamp: new Date(START.getTime() + 10_000), heartRate: 150 },
        { timestamp: new Date(START.getTime() + 9_000), heartRate: 151 },
        { timestamp: new Date(START.getTime() + 11_000), heartRate: 152 },
        { timestamp: new Date(START.getTime() + 12_000), heartRate: 153 },
      ],
    });
    expect(result.points[0].t).toBe(0);
    expect(result.points[1].t).toBeCloseTo(0.001, 6);
    expect(result.points[2].t).toBeCloseTo(1, 6);
    expect(result.points[3].t).toBeCloseTo(2, 6);
    expect(result.warnings.some((warning) => warning.includes("no monótonos"))).toBe(true);
  });

  it("descarta registros sin datos y re-cero el tiempo desde el primer punto útil", () => {
    const result = normalizeFitMessages({
      recordMesgs: [
        { timestamp: START },
        { timestamp: new Date(START.getTime() + 2000), heartRate: 150 },
        { timestamp: new Date(START.getTime() + 3000), heartRate: 151 },
      ],
    });
    expect(result.points).toHaveLength(2);
    expect(result.points[0].t).toBe(0);
    expect(result.points[1].t).toBe(1);
    expect(result.startedAtMs).toBe(START.getTime());
  });

  it("maneja FIT sin registros y sin mensaje de sesión", () => {
    const empty = normalizeFitMessages({});
    expect(empty.points).toEqual([]);
    expect(empty.sportType).toBe("other");
    expect(empty.sessionMetrics.avgHr).toBeNull();
    expect(empty.warnings.some((warning) => warning.includes("no contiene registros"))).toBe(true);
    expect(empty.warnings.some((warning) => warning.includes("datos utilizables"))).toBe(true);

    const trail = normalizeFitMessages(
      {
        recordMesgs: [
          { timestamp: START, heartRate: 150, cadence: 85 },
          { timestamp: new Date(START.getTime() + 1000), heartRate: 151, cadence: 86 },
        ],
      },
      { sportHint: "TrailRun", nameHint: "Trail de prueba" },
    );
    expect(trail.sportType).toBe("trail_running");
    expect(trail.family).toBe("run");
    expect(trail.nameHint).toBe("Trail de prueba");
    expect(trail.timezone).toBeNull();
    expect(trail.warnings.some((warning) => warning.includes("Sin hora de inicio"))).toBe(true);
  });

  it("ignora coordenadas fuera de rango, FC 0 y potencia negativa", () => {
    const result = normalizeFitMessages({
      recordMesgs: [
        {
          timestamp: START,
          positionLat: 0x7fffffff,
          positionLong: 0x7fffffff,
          heartRate: 0,
          power: -3,
          cadence: 0,
        },
      ],
    });
    expect(result.points).toHaveLength(1);
    expect(result.points[0]).toMatchObject({ lat: null, lon: null, hr: null, pwr: null, cad: 0 });
  });

  it("tolera timezone ausente o diferencia absurda", () => {
    const same = normalizeFitMessages({
      activityMesgs: [{ timestamp: START, localTimestamp: START }],
      recordMesgs: [
        { timestamp: START, heartRate: 140 },
        { timestamp: START, heartRate: 141 },
      ],
    });
    expect(same.timezone).toBe("UTC+00:00");

    const absurd = normalizeFitMessages({
      activityMesgs: [
        { timestamp: START, localTimestamp: new Date(START.getTime() + 20 * 3_600_000) },
      ],
      recordMesgs: [{ timestamp: START, heartRate: 140 }],
    });
    expect(absurd.timezone).toBeNull();
  });
});
