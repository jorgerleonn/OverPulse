import { z } from "zod";

/**
 * Validación de forma del payload que envía el Web Worker al endpoint de
 * guardado (`POST /api/import/save`). No recalcula las métricas: el motor ya
 * corrió en el navegador; aquí se comprueban tipos y rangos básicos antes de
 * persistir y se limita el tamaño de cada parte.
 */

const finite = z.number().refine((value) => Number.isFinite(value), { message: "Número no válido" });
const nullableFinite = finite.nullable();

const streamArray = z.array(nullableFinite).max(500_000);

export const StreamColumnsSchema = z
  .object({
    t: streamArray,
    lat: streamArray,
    lon: streamArray,
    dist: streamArray,
    alt: streamArray,
    alt_smooth: streamArray,
    vel: streamArray,
    grade: streamArray,
    gap_pace: streamArray,
    hr: streamArray,
    cad: streamArray,
    pwr: streamArray,
  })
  .strict();

export const ActivitySummarySchema = z
  .object({
    elapsedTimeS: finite,
    movingTimeS: finite,
    distanceM: finite.min(0).max(1_000_000),
    elevationGainM: finite,
    elevationLossM: finite,
    minElevM: nullableFinite,
    maxElevM: nullableFinite,
    avgPaceSPerKm: nullableFinite,
    avgGapSPerKm: nullableFinite,
    avgSpeedMs: nullableFinite,
    avgGapSpeedMs: nullableFinite,
    avgHr: nullableFinite,
    maxHr: nullableFinite,
    avgCadence: nullableFinite,
    avgPower: nullableFinite,
    avgStrideM: nullableFinite,
    trimp: nullableFinite,
    rtss: finite,
    aerobicDecouplingPct: nullableFinite,
  })
  .strict();

const bboxSchema = z
  .object({
    minLat: finite,
    maxLat: finite,
    minLon: finite,
    maxLon: finite,
  })
  .strict();

const geojsonSchema = z
  .object({
    type: z.literal("LineString"),
    coordinates: z.array(z.tuple([finite, finite])).min(2).max(300_000),
  })
  .strict();

export const FitSavePayloadSchema = z
  .object({
    rowId: z.string().min(1).max(128),
    inputId: z.string().min(1).max(128),
    fileName: z.string().min(1).max(500),
    baseName: z.string().min(1).max(500),
    archiveName: z.string().max(500).nullable(),
    fileHash: z.string().regex(/^[0-9a-f]{64}$/i),
    fileSize: z.number().int().min(1).max(50 * 1024 * 1024),
    name: z.string().trim().min(1).max(200),
    sportType: z.string().trim().min(1).max(40),
    startedAt: z.string().min(1).max(64),
    startedAtMs: finite,
    timezone: z.string().max(64).nullable(),
    summary: ActivitySummarySchema,
    streams: StreamColumnsSchema,
    splits: z.array(z.unknown()).max(2000),
    bestEfforts: z.array(z.unknown()).max(200),
    zones: z.record(z.string(), z.unknown()),
    gradeDistribution: z.array(z.unknown()).max(32),
    bbox: bboxSchema.nullable(),
    geojson: geojsonSchema.nullable(),
    externalId: z.string().max(64).nullable(),
    metadata: z.record(z.string(), z.unknown()),
    warnings: z.array(z.string().max(500)).max(100),
  })
  .strict();

export type FitSavePayload = z.infer<typeof FitSavePayloadSchema>;

export const ExistingLookupBodySchema = z
  .object({
    items: z
      .array(
        z
          .object({
            fileHash: z.string().regex(/^[0-9a-f]{64}$/i),
            externalId: z.string().max(64).nullable().optional(),
            startedAtMs: finite.optional(),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
