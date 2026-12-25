import type { RawStreamPoint } from "@/lib/analytics/types";

/* --------------------------------------------------------------------------
 * Normalización FIT → esquema canónico OverPulse.
 * Funciones puras (sin SDK) para poder testear con mensajes simulados.
 * -------------------------------------------------------------------------- */

export type FitSportFamily = "run" | "ride" | "swim" | "walk" | "hike" | "other";

export interface FitSportInfo {
  sportType: string;
  family: FitSportFamily;
}

/** Forma laxa de los mensajes que devuelve `Decoder.read()` de @garmin/fitsdk. */
export interface FitRecordLike {
  timestamp?: Date | string | number | null;
  positionLat?: number | null;
  positionLong?: number | null;
  altitude?: number | null;
  enhancedAltitude?: number | null;
  heartRate?: number | null;
  cadence?: number | null;
  fractionalCadence?: number | null;
  distance?: number | null;
  speed?: number | null;
  enhancedSpeed?: number | null;
  power?: number | null;
}

export interface FitSessionLike {
  timestamp?: Date | string | number | null;
  startTime?: Date | string | number | null;
  sport?: string | number | null;
  subSport?: string | number | null;
  totalElapsedTime?: number | null;
  totalTimerTime?: number | null;
  totalDistance?: number | null;
  totalAscent?: number | null;
  totalDescent?: number | null;
  avgSpeed?: number | null;
  enhancedAvgSpeed?: number | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  avgCadence?: number | null;
  avgRunningCadence?: number | null;
  avgPower?: number | null;
  totalCalories?: number | null;
}

export interface FitActivityLike {
  timestamp?: Date | string | number | null;
  localTimestamp?: Date | string | number | null;
  totalTimerTime?: number | null;
  numSessions?: number | null;
  type?: string | number | null;
}

export interface FitFileIdLike {
  type?: string | number | null;
  manufacturer?: string | number | null;
  product?: string | number | null;
  garminProduct?: string | number | null;
  timeCreated?: Date | string | number | null;
  productName?: string | null;
}

export interface FitMessagesLike {
  fileIdMesgs?: FitFileIdLike[];
  sessionMesgs?: FitSessionLike[];
  activityMesgs?: FitActivityLike[];
  recordMesgs?: FitRecordLike[];
}

export interface FitNormalizationContext {
  /** Pista de deporte (p. ej. columna Activity Type del CSV de Strava). */
  sportHint?: string | null;
  /** Nombre sugerido (columna Activity Name del CSV). */
  nameHint?: string | null;
  /** Fecha de respaldo si el FIT no trae ninguna. */
  fallbackStartedAt?: string | null;
}

export interface FitSessionMetrics {
  elapsedTimeS: number | null;
  timerTimeS: number | null;
  totalDistanceM: number | null;
  totalAscentM: number | null;
  totalDescentM: number | null;
  avgSpeedMs: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  avgPower: number | null;
  totalCalories: number | null;
}

export interface NormalizedFitActivity {
  sportType: string;
  family: FitSportFamily;
  /** ISO UTC. Prioridad: session.startTime → file_id.timeCreated → primer record. */
  startedAt: string;
  startedAtMs: number;
  timezone: string | null;
  points: RawStreamPoint[];
  sessionMetrics: FitSessionMetrics;
  metadata: Record<string, unknown>;
  warnings: string[];
  nameHint: string | null;
}

const FIT_EPOCH_OFFSET_S = 631_065_600; // 1989-12-31T00:00:00Z
const SEMICIRCLE_TO_DEG = 180 / 2_147_483_648;

/* -------------------------------------------------------------------------- */
/* Deportes                                                                   */
/* -------------------------------------------------------------------------- */

export function familyFromSportType(sportType: string): FitSportFamily {
  const value = sportType.toLowerCase();
  if (value.includes("run")) return "run";
  if (value.includes("cycl") || value.includes("rid") || value.includes("bik")) return "ride";
  if (value.includes("swim")) return "swim";
  if (value.includes("walk")) return "walk";
  if (value.includes("hik")) return "hike";
  return "other";
}

function numericFitSport(value: number): string {
  switch (value) {
    case 1:
      return "running";
    case 2:
      return "cycling";
    case 5:
      return "swimming";
    case 11:
      return "walking";
    case 17:
      return "hiking";
    default:
      return "other";
  }
}

/**
 * Convierte etiquetas de Strava/FIT ("Run", "TrailRun", "VirtualRun",
 * "Ride", "cycling", ids numéricos FIT…) al tipo canónico.
 */
export function normalizeSportType(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return numericFitSport(value);
  if (typeof value !== "string") return "other";

  const raw = value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!raw) return "other";

  const compact = raw.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

  if (compact === "generic" || compact === "other" || compact === "all" || compact === "none") {
    return "other";
  }
  if (compact.includes("trail") && (compact.includes("run") || compact === "trail")) {
    return "trail_running";
  }
  if (
    compact.includes("treadmill") ||
    compact.includes("virtualrun") ||
    compact.includes("virtual_run") ||
    compact.includes("indoor_run") ||
    compact === "indoor_running"
  ) {
    return "treadmill_running";
  }
  if (compact.includes("track") && compact.includes("run")) {
    return "track_running";
  }
  if (compact.includes("run") || compact.includes("correr") || compact.includes("carrera")) {
    return "running";
  }
  if (compact.includes("mountain") && (compact.includes("bike") || compact.includes("bik") || compact.includes("ride"))) {
    return "mountain_biking";
  }
  if (compact.includes("gravel")) {
    return "gravel_cycling";
  }
  if (
    compact.includes("cycl") ||
    compact.includes("bike") ||
    compact.includes("bici") ||
    compact.includes("ciclismo") ||
    compact.includes("ride")
  ) {
    return "cycling";
  }
  if (compact.includes("swim") || compact.includes("natacion")) return "swimming";
  if (compact.includes("walk") || compact.includes("caminata")) return "walking";
  if (compact.includes("hik") || compact.includes("senderismo")) return "hiking";
  return compact;
}

/** Resuelve deporte FIT + subdeporte + pista externa a un tipo canónico. */
export function normalizeFitSport(
  sport: unknown,
  subSport: unknown,
  hint?: string | null,
): FitSportInfo {
  let sportType = normalizeSportType(sport);
  if (sportType === "other" && hint) sportType = normalizeSportType(hint);

  const family = familyFromSportType(sportType);
  const subString = typeof subSport === "string" ? subSport.toLowerCase() : "";
  const subNumber = typeof subSport === "number" ? subSport : null;

  if (family === "run") {
    if (subString.includes("trail") || subNumber === 3) sportType = "trail_running";
    else if (
      subString.includes("treadmill") ||
      subString.includes("indoor") ||
      subNumber === 1
    ) {
      sportType = "treadmill_running";
    } else if (subString.includes("track") || subNumber === 4) {
      sportType = "track_running";
    } else if (
      !["trail_running", "treadmill_running", "track_running"].includes(sportType)
    ) {
      sportType = "running";
    }
  } else if (family === "ride") {
    if (subString.includes("mountain") || subNumber === 8) sportType = "mountain_biking";
    else if (subString.includes("gravel")) sportType = "gravel_cycling";
    else if (sportType === "other") sportType = "cycling";
  }

  return { sportType, family: familyFromSportType(sportType) };
}

/* -------------------------------------------------------------------------- */
/* Utilidades de valores FIT                                                  */
/* -------------------------------------------------------------------------- */

function finiteOrNull(value: unknown): number | null {
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : null;
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Convierte Date / timestamp FIT / epoch Unix / ISO a milisegundos UTC. */
export function fitValueToEpochMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const numeric = finiteOrNull(value);
  if (numeric === null) return null;
  const abs = Math.abs(numeric);
  if (abs >= 1e11) return numeric; // ya es milisegundos
  // Los valores numéricos de FIT son segundos desde 1989-12-31T00:00:00Z.
  return (numeric + FIT_EPOCH_OFFSET_S) * 1000;
}

function semicirclesToDegrees(value: unknown): number | null {
  const numeric = finiteOrNull(value);
  if (numeric === null) return null;
  const degrees = numeric * SEMICIRCLE_TO_DEG;
  return Number.isFinite(degrees) ? degrees : null;
}

/**
 * Añade la parte fraccionaria (si existe) y convierte la cadencia de running
 * de zancadas/min (FIT) a pasos/min. Si ya viene en pasos/min (p. ej. > 120)
 * no la duplica. En ciclismo conserva rpm.
 */
export function normalizeCadence(
  cadence: unknown,
  fractionalCadence: unknown,
  family: FitSportFamily,
): number | null {
  const integer = finiteOrNull(cadence);
  const fractional = finiteOrNull(fractionalCadence);
  if (integer === null && fractional === null) return null;
  const combined = (integer ?? 0) + (fractional !== null ? fractional / 128 : 0);
  if (!Number.isFinite(combined) || combined < 0) return null;
  let result = combined;
  if (family === "run" && combined > 0 && combined <= 120) result = combined * 2;
  return Math.round(result * 10) / 10;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function timezoneFromActivity(activity: FitActivityLike | undefined): string | null {
  if (!activity) return null;
  const utcMs = fitValueToEpochMs(activity.timestamp);
  const localMs = fitValueToEpochMs(activity.localTimestamp);
  if (utcMs === null || localMs === null) return null;
  const diffMinutes = Math.round((localMs - utcMs) / 60_000);
  if (!Number.isFinite(diffMinutes) || Math.abs(diffMinutes) > 14 * 60) return null;
  const sign = diffMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(diffMinutes);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;
  return `UTC${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function metaValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return Number(value);
  return String(value);
}

/* -------------------------------------------------------------------------- */
/* Normalización principal                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Normaliza los mensajes de un FIT a un stream canónico:
 * - timestamps relativos `t` en segundos (rellena huecos a 1 Hz),
 * - GPS de semicírculos a grados, altitud/speed preferentemente "enhanced",
 * - distancia del dispositivo si existe (el motor hace fallback Haversine),
 * - cadencia running en pasos/min y FC/potencia saneadas.
 */
export function normalizeFitMessages(
  messages: FitMessagesLike,
  context: FitNormalizationContext = {},
): NormalizedFitActivity {
  const records = Array.isArray(messages.recordMesgs) ? messages.recordMesgs : [];
  const session = messages.sessionMesgs?.[0];
  const activity = messages.activityMesgs?.[0];
  const fileId = messages.fileIdMesgs?.[0];

  const sportInfo = normalizeFitSport(session?.sport, session?.subSport, context.sportHint);
  const warnings: string[] = [];

  const sessionStartMs = fitValueToEpochMs(session?.startTime);
  const fileCreatedMs = fitValueToEpochMs(fileId?.timeCreated);
  const firstValidIndex = records.findIndex((record) => fitValueToEpochMs(record?.timestamp) !== null);
  const firstValidTs =
    firstValidIndex >= 0 ? fitValueToEpochMs(records[firstValidIndex]?.timestamp) : null;
  const fallbackMs = fitValueToEpochMs(context.fallbackStartedAt) ?? Date.now();
  const startedAtMs = sessionStartMs ?? fileCreatedMs ?? firstValidTs ?? fallbackMs;

  if (records.length === 0) warnings.push("El FIT no contiene registros (recordMesgs).");
  if (sessionStartMs === null) warnings.push("Sin hora de inicio de sesión; se usó la primera marca disponible.");

  let backfilled = 0;
  let adjustedNonMonotonic = 0;
  let previousTs: number | null = null;

  interface Candidate {
    tsMs: number;
    point: RawStreamPoint;
  }
  const candidates: Candidate[] = [];

  for (let i = 0; i < records.length; i += 1) {
    const record = records[i] ?? {};
    const ownTs = fitValueToEpochMs(record.timestamp);
    let tsMs: number;

    if (ownTs !== null) {
      tsMs = ownTs;
    } else if (firstValidTs !== null && firstValidIndex >= 0) {
      tsMs =
        i < firstValidIndex
          ? firstValidTs - (firstValidIndex - i) * 1000
          : (previousTs ?? firstValidTs) + 1000;
      backfilled += 1;
    } else {
      tsMs = startedAtMs + i * 1000;
      backfilled += 1;
    }

    if (previousTs !== null && tsMs < previousTs) {
      adjustedNonMonotonic += 1;
      tsMs = previousTs + 1;
    }
    previousTs = tsMs;

    const latRaw = semicirclesToDegrees(record.positionLat);
    const lonRaw = semicirclesToDegrees(record.positionLong);
    const hasCoords =
      latRaw !== null &&
      lonRaw !== null &&
      latRaw >= -90 &&
      latRaw <= 90 &&
      lonRaw >= -180 &&
      lonRaw <= 180;
    const lat = hasCoords ? roundTo(latRaw, 7) : null;
    const lon = hasCoords ? roundTo(lonRaw, 7) : null;

    const altSource = finiteOrNull(record.enhancedAltitude) ?? finiteOrNull(record.altitude);
    const dist = finiteOrNull(record.distance);
    const speed = finiteOrNull(record.enhancedSpeed) ?? finiteOrNull(record.speed);
    const hrRaw = finiteOrNull(record.heartRate);
    const hr = hrRaw !== null && hrRaw > 0 ? hrRaw : null;
    const cadence = normalizeCadence(record.cadence, record.fractionalCadence, sportInfo.family);
    const pwrRaw = finiteOrNull(record.power);
    const power = pwrRaw !== null && pwrRaw >= 0 ? pwrRaw : null;

    const useful =
      lat !== null ||
      lon !== null ||
      altSource !== null ||
      dist !== null ||
      hr !== null ||
      cadence !== null ||
      power !== null ||
      speed !== null;
    if (!useful) continue;

    candidates.push({
      tsMs,
      point: {
        t: 0,
        lat,
        lon,
        dist: dist !== null && dist >= 0 ? dist : null,
        alt: altSource,
        hr,
        cad: cadence,
        pwr: power,
        speed: speed !== null && speed >= 0 ? speed : null,
      },
    });
  }

  const firstCandidateTs = candidates.length > 0 ? candidates[0].tsMs : startedAtMs;
  const points: RawStreamPoint[] = candidates.map(({ tsMs, point }) => ({
    ...point,
    t: roundTo((tsMs - firstCandidateTs) / 1000, 3),
  }));

  if (backfilled > 0) {
    warnings.push(
      firstValidTs === null
        ? "Los registros no traen timestamp; se asumió una frecuencia de 1 Hz."
        : `${backfilled} registros sin timestamp; se interpolaron a 1 Hz.`,
    );
  }
  if (adjustedNonMonotonic > 0) {
    warnings.push(`${adjustedNonMonotonic} timestamps no monótonos fueron ajustados.`);
  }
  if (points.length === 0) warnings.push("No se encontraron muestras con datos utilizables.");

  const avgCadenceRaw =
    finiteOrNull(session?.avgRunningCadence) ?? finiteOrNull(session?.avgCadence);
  const avgCadence =
    avgCadenceRaw === null
      ? null
      : normalizeCadence(avgCadenceRaw, null, sportInfo.family);

  const sessionMetrics: FitSessionMetrics = {
    elapsedTimeS: finiteOrNull(session?.totalElapsedTime),
    timerTimeS: finiteOrNull(session?.totalTimerTime),
    totalDistanceM: finiteOrNull(session?.totalDistance),
    totalAscentM: finiteOrNull(session?.totalAscent),
    totalDescentM: finiteOrNull(session?.totalDescent),
    avgSpeedMs: finiteOrNull(session?.enhancedAvgSpeed) ?? finiteOrNull(session?.avgSpeed),
    avgHr: finiteOrNull(session?.avgHeartRate),
    maxHr: finiteOrNull(session?.maxHeartRate),
    avgCadence,
    avgPower: finiteOrNull(session?.avgPower),
    totalCalories: finiteOrNull(session?.totalCalories),
  };

  const metadata: Record<string, unknown> = {
    fitFileType: metaValue(fileId?.type),
    fitManufacturer: metaValue(fileId?.manufacturer),
    fitProduct: metaValue(fileId?.product ?? fileId?.garminProduct),
    fitProductName: metaValue(fileId?.productName),
    sportRaw: metaValue(session?.sport),
    subSportRaw: metaValue(session?.subSport),
    sessionElapsedTimeS: sessionMetrics.elapsedTimeS,
    sessionTimerTimeS: sessionMetrics.timerTimeS,
    sessionTotalDistanceM: sessionMetrics.totalDistanceM,
    sessionAscentM: sessionMetrics.totalAscentM,
    sessionDescentM: sessionMetrics.totalDescentM,
    sessionAvgHr: sessionMetrics.avgHr,
    sessionMaxHr: sessionMetrics.maxHr,
    sessionAvgCadence: sessionMetrics.avgCadence,
  };

  return {
    sportType: sportInfo.sportType,
    family: sportInfo.family,
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    timezone: timezoneFromActivity(activity),
    points,
    sessionMetrics,
    metadata,
    warnings,
    nameHint: context.nameHint?.trim() || null,
  };
}
