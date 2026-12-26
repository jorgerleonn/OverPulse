import { clamp } from "@/lib/analytics/math";
import type {
  AnalyticsSettings,
  GradeBucket,
  GradeKey,
  HrZoneDefinition,
  PaceZoneDefinition,
  ZoneBucket,
  ZoneSummary,
} from "@/lib/analytics/types";
import { buildHrZones, buildPaceZones } from "@/lib/settings";

export type ZoneNumber = 1 | 2 | 3 | 4 | 5;

export interface GradeBucketDefinition {
  key: GradeKey;
  label: string;
  /** Límites en porcentaje (null = abierto). */
  minPct: number | null;
  maxPct: number | null;
}

/** Paleta divergente perceptual de pendiente (leyenda y mapa). */
export const GRADE_COLORS: Record<GradeKey, string> = {
  strong_down: "#22d3ee",
  down: "#60a5fa",
  flat: "#a3e635",
  mod_up: "#fb923c",
  steep_up: "#ef4444",
  wall: "#e879f9",
};

export const GRADE_BUCKET_DEFINITIONS: readonly GradeBucketDefinition[] = [
  { key: "strong_down", label: "Bajada fuerte", minPct: null, maxPct: -6 },
  { key: "down", label: "Bajada suave", minPct: -6, maxPct: -2 },
  { key: "flat", label: "Llano", minPct: -2, maxPct: 2 },
  { key: "mod_up", label: "Subida moderada", minPct: 2, maxPct: 6 },
  { key: "steep_up", label: "Subida fuerte", minPct: 6, maxPct: 10 },
  { key: "wall", label: "Muro", minPct: 10, maxPct: null },
];

/** Zona de FC (1-5). Los valores por debajo de la zona 1 cuentan como Z1. */
export function classifyHrZone(hr: number, zones: HrZoneDefinition[]): ZoneNumber {
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    if (hr >= zones[i].min) {
      return clamp(i + 1, 1, 5) as ZoneNumber;
    }
  }
  return 1;
}

/**
 * Zona de ritmo (1 = más lenta, 5 = más rápida) a partir de un ritmo en
 * s/km. Se evalúan los límites superiores (ritmo más lento) de la zona más
 * rápida a la más lenta.
 */
export function classifyPaceZone(paceSPerKm: number, zones: PaceZoneDefinition[]): ZoneNumber {
  if (!Number.isFinite(paceSPerKm) || paceSPerKm <= 0) return 1;
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    const upper = zones[i].maxPaceSPerKm;
    if (upper === null || (Number.isFinite(upper) && paceSPerKm <= upper + 1e-9)) {
      return clamp(i + 1, 1, 5) as ZoneNumber;
    }
  }
  return 1;
}

/** Índice de bucket de pendiente (0..5) para una pendiente en decimal. */
export function gradeBucketIndex(gradeDecimal: number): number {
  if (gradeDecimal < -0.06) return 0;
  if (gradeDecimal < -0.02) return 1;
  if (gradeDecimal < 0.02) return 2;
  if (gradeDecimal < 0.06) return 3;
  if (gradeDecimal < 0.1) return 4;
  return 5;
}

export interface ZoneSeriesInput {
  moving: boolean[];
  dtWeightS: number[];
  hr: (number | null)[];
  velocity: number[];
  gapSpeed: number[];
}

function emptyZoneBucket(
  zone: ZoneNumber,
  name: string,
  min: number | null,
  max: number | null,
): ZoneBucket {
  return { zone, name, seconds: 0, percent: 0, min, max };
}

export type ZoneSummarySettings = Partial<
  Pick<AnalyticsSettings, "maxHr" | "restHr" | "thresholdPaceSPerKm" | "hrZones" | "paceZones">
>;

const DEFAULT_MAX_HR = 190;
const DEFAULT_REST_HR = 55;
const DEFAULT_THRESHOLD_PACE = 270;

/** Distribución de tiempo en 5 zonas de FC, ritmo real y ritmo GAP. */
export function computeZoneSummary(
  input: ZoneSeriesInput,
  settings: ZoneSummarySettings,
): ZoneSummary {
  const maxHr = settings.maxHr ?? DEFAULT_MAX_HR;
  const restHr = settings.restHr ?? DEFAULT_REST_HR;
  const thresholdPace = settings.thresholdPaceSPerKm ?? DEFAULT_THRESHOLD_PACE;
  const hrZones = settings.hrZones ?? buildHrZones(maxHr, restHr);
  const paceZones = settings.paceZones ?? buildPaceZones(thresholdPace);

  const hrSeconds = [0, 0, 0, 0, 0];
  const paceSeconds = [0, 0, 0, 0, 0];
  const gapSeconds = [0, 0, 0, 0, 0];

  const n = Math.min(
    input.moving.length,
    input.dtWeightS.length,
    input.hr.length,
    input.velocity.length,
    input.gapSpeed.length,
  );

  for (let i = 0; i < n; i += 1) {
    const weight = input.dtWeightS[i];
    if (!(weight > 0)) continue;

    const hr = input.hr[i];
    if (hr !== null && hr > 0) {
      hrSeconds[classifyHrZone(hr, hrZones) - 1] += weight;
    }

    if (!input.moving[i]) continue;

    const velocity = input.velocity[i];
    if (velocity > 0) {
      const zone = classifyPaceZone(1000 / velocity, paceZones);
      paceSeconds[zone - 1] += weight;
    }

    const gap = input.gapSpeed[i];
    if (gap > 0) {
      const zone = classifyPaceZone(1000 / gap, paceZones);
      gapSeconds[zone - 1] += weight;
    }
  }

  const build = (
    zoneDefs: Array<HrZoneDefinition | PaceZoneDefinition>,
    seconds: number[],
    kind: "hr" | "pace" | "gap",
  ): ZoneBucket[] => {
    const total = seconds.reduce((sum, value) => sum + value, 0);
    return seconds.map((value, index) => {
      const zone = (index + 1) as ZoneNumber;
      const definition = zoneDefs[index];
      let min: number | null;
      let max: number | null;
      if (kind === "hr") {
        const hrDef = definition as HrZoneDefinition;
        min = hrDef.min;
        max = hrDef.max;
      } else {
        const paceDef = definition as PaceZoneDefinition;
        min = paceDef.minPaceSPerKm;
        max = paceDef.maxPaceSPerKm;
      }
      return {
        zone,
        name: definition.name,
        seconds: value,
        percent: total > 0 ? (value / total) * 100 : 0,
        min,
        max,
      };
    });
  };

  return {
    hr: build(hrZones, hrSeconds, "hr"),
    pace: build(paceZones, paceSeconds, "pace"),
    gap: build(paceZones, gapSeconds, "gap"),
  };
}

/** Porcentajes de tiempo (0-100) en Z1..Z5 de frecuencia cardíaca. */
export type HrZonePercents = [number, number, number, number, number];

/**
 * Extrae los porcentajes de entrenamiento por zonas cardiacas a partir del
 * resumen de zonas. Devuelve `null` si la actividad no tiene datos de FC.
 * Se recalcula desde `seconds` para evitar porcentajes obsoletos.
 */
export function hrZonePercents(zones: ZoneSummary | null | undefined): HrZonePercents | null {
  const buckets = zones?.hr;
  if (!Array.isArray(buckets) || buckets.length !== 5) return null;

  const sorted = [...buckets].sort((a, b) => a.zone - b.zone);
  const seconds = sorted.map((bucket) => (Number.isFinite(bucket.seconds) && bucket.seconds > 0 ? bucket.seconds : 0));
  const total = seconds.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;

  const percents = seconds.map((value) => Math.round((value / total) * 1000) / 10);
  return percents as HrZonePercents;
}

export interface GradeDistributionInput {
  grade: number[];
  moving: boolean[];
  dtWeightS: number[];
  velocity: number[];
}

/** Tiempo, distancia y porcentajes por rango de pendiente (solo movimiento). */
export function computeGradeDistribution(input: GradeDistributionInput): GradeBucket[] {
  const seconds = GRADE_BUCKET_DEFINITIONS.map(() => 0);
  const distance = GRADE_BUCKET_DEFINITIONS.map(() => 0);
  const n = Math.min(
    input.grade.length,
    input.moving.length,
    input.dtWeightS.length,
    input.velocity.length,
  );

  for (let i = 0; i < n; i += 1) {
    const weight = input.dtWeightS[i];
    if (!input.moving[i] || !(weight > 0)) continue;
    const bucket = gradeBucketIndex(input.grade[i]);
    seconds[bucket] += weight;
    distance[bucket] += Math.max(0, input.velocity[i]) * weight;
  }

  const totalSeconds = seconds.reduce((sum, value) => sum + value, 0);
  const totalDistance = distance.reduce((sum, value) => sum + value, 0);

  return GRADE_BUCKET_DEFINITIONS.map((definition, index) => ({
    key: definition.key,
    label: definition.label,
    minPct: definition.minPct,
    maxPct: definition.maxPct,
    seconds: seconds[index],
    distanceM: distance[index],
    timePct: totalSeconds > 0 ? (seconds[index] / totalSeconds) * 100 : 0,
    distancePct: totalDistance > 0 ? (distance[index] / totalDistance) * 100 : 0,
  }));
}

/** Buckets de zonas vacíos (para actividades sin streams). */
export function emptyZoneSummary(settings: AnalyticsSettings): ZoneSummary {
  const hrZones = settings.hrZones ?? buildHrZones(settings.maxHr, settings.restHr);
  const paceZones = settings.paceZones ?? buildPaceZones(settings.thresholdPaceSPerKm);
  const build = (
    defs: Array<HrZoneDefinition | PaceZoneDefinition>,
    kind: "hr" | "pace" | "gap",
  ): ZoneBucket[] =>
    defs.map((definition, index) => {
      const zone = (index + 1) as ZoneNumber;
      if (kind === "hr") {
        const hrDef = definition as HrZoneDefinition;
        return emptyZoneBucket(zone, hrDef.name, hrDef.min, hrDef.max);
      }
      const paceDef = definition as PaceZoneDefinition;
      return emptyZoneBucket(zone, paceDef.name, paceDef.minPaceSPerKm, paceDef.maxPaceSPerKm);
    });
  return {
    hr: build(hrZones, "hr"),
    pace: build(paceZones, "pace"),
    gap: build(paceZones, "gap"),
  };
}
