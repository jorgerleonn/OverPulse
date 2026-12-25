/* --------------------------------------------------------------------------
 * OverPulse · Tipos canónicos del motor de análisis
 * Un único esquema para actividades procedentes de .fit y de la API de Strava.
 * -------------------------------------------------------------------------- */

export type Units = "km" | "mi";

export type GradeKey =
  | "strong_down"
  | "down"
  | "flat"
  | "mod_up"
  | "steep_up"
  | "wall";

export type BestEffortKey = "400m" | "1k" | "1mi" | "5k" | "10k" | "half" | "marathon";

/** Zona de frecuencia cardiaca en bpm. `max` exclusivo; `null` = sin límite. */
export interface HrZoneDefinition {
  name: string;
  min: number;
  max: number | null;
}

/**
 * Zona de ritmo en segundos/km. `minPaceSPerKm` es el límite rápido (menor
 * número de segundos) y `maxPaceSPerKm` el límite lento. `null` = abierto.
 */
export interface PaceZoneDefinition {
  name: string;
  minPaceSPerKm: number | null;
  maxPaceSPerKm: number | null;
}

/** Ajustes que afectan al cálculo de métricas (compartidos cliente/servidor). */
export interface AnalyticsSettings {
  maxHr: number;
  restHr: number;
  thresholdPaceSPerKm: number;
  minMovingSpeedMs: number;
  elevSmoothWindow: number;
  elevHysteresisM: number;
  gradeWindowM: number;
  units: Units;
  hrZones?: HrZoneDefinition[] | null;
  paceZones?: PaceZoneDefinition[] | null;
  /** Clamp de pendiente para color/visualización (fracción, 0.30 = ±30 %). */
  gradeClamp?: number;
}

/** Punto crudo normalizado antes del motor (entrada de `computeActivityMetrics`). */
export interface RawStreamPoint {
  /** Segundos desde el inicio de la actividad. */
  t: number;
  lat?: number | null;
  lon?: number | null;
  /** Distancia acumulada del dispositivo en metros (si existe). */
  dist?: number | null;
  /** Altitud cruda en metros. */
  alt?: number | null;
  hr?: number | null;
  /** Cadencia en pasos/min (running) o rpm (ciclismo). */
  cad?: number | null;
  pwr?: number | null;
  /** Velocidad del dispositivo en m/s (opcional). */
  speed?: number | null;
}

/**
 * Columnas compactas (arrays columnares) que se guardan en
 * `activity_streams.points_json`. Nunca un array de objetos por punto.
 */
export interface StreamColumns {
  t: number[];
  lat: (number | null)[];
  lon: (number | null)[];
  dist: number[];
  alt: (number | null)[];
  alt_smooth: (number | null)[];
  vel: number[];
  /** Pendiente para visualización en fracción (0.05 = +5 %), ya con clamp. */
  grade: number[];
  /** Ritmo equivalente en llano (GAP) en s/km; `null` si no hay movimiento. */
  gap_pace: (number | null)[];
  hr: (number | null)[];
  cad: (number | null)[];
  pwr: (number | null)[];
}

/** Streams calculados + metadatos internos para splits/zonas. */
export interface ComputedStreams {
  columns: StreamColumns;
  /** Pendiente sin clamp de visualización (fracción), clamp ±0.45 para GAP. */
  gradeRaw: number[];
  /** Velocidad equivalente en llano (m/s). */
  gapSpeed: number[];
  moving: boolean[];
  /** Peso temporal de cada muestra (trapecio, segundos). */
  dtWeightS: number[];
  cumulativeGainM: number[];
  cumulativeLossM: number[];
}

export interface ActivitySummaryMetrics {
  elapsedTimeS: number;
  movingTimeS: number;
  distanceM: number;
  elevationGainM: number;
  elevationLossM: number;
  minElevM: number | null;
  maxElevM: number | null;
  avgPaceSPerKm: number | null;
  avgGapSPerKm: number | null;
  avgSpeedMs: number | null;
  avgGapSpeedMs: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  avgPower: number | null;
  avgStrideM: number | null;
  trimp: number | null;
  rtss: number;
  aerobicDecouplingPct: number | null;
}

export interface Split {
  index: number;
  /** Distancia de inicio/fin dentro de la actividad (metros). */
  startDistanceM: number;
  endDistanceM: number;
  distanceM: number;
  elapsedTimeS: number;
  movingTimeS: number;
  paceSPerKm: number;
  gapSPerKm: number;
  elevGainM: number;
  elevLossM: number;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  avgPower: number | null;
  partial: boolean;
}

export interface BestEffort {
  key: BestEffortKey;
  label: string;
  distanceM: number;
  durationS: number;
  paceSPerKm: number;
  startDistanceM: number;
  endDistanceM: number;
}

export interface ZoneBucket {
  zone: 1 | 2 | 3 | 4 | 5;
  name: string;
  seconds: number;
  percent: number;
  /** Límites en bpm (FC) o s/km (ritmo/GAP). */
  min: number | null;
  max: number | null;
}

export interface ZoneSummary {
  hr: ZoneBucket[];
  pace: ZoneBucket[];
  gap: ZoneBucket[];
}

export interface GradeBucket {
  key: GradeKey;
  label: string;
  minPct: number | null;
  maxPct: number | null;
  seconds: number;
  distanceM: number;
  timePct: number;
  distancePct: number;
}

export interface ActivityMetrics {
  streams: ComputedStreams;
  summary: ActivitySummaryMetrics;
  splits: Split[];
  bestEfforts: BestEffort[];
  zones: ZoneSummary;
  gradeDistribution: GradeBucket[];
}

/** Bounding box geográfico en grados. */
export interface Bbox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/** Firma de deduplicación calculada a partir de los streams. */
export interface ActivityFingerprint {
  startedAtIso: string;
  distanceM: number;
  startedAtMs: number;
  distanceRounded: number;
}

export type ActivitySource = "fit" | "strava_api";

/** Resumen de actividad almacenado en la tabla `activities`. */
export interface ActivityRecord {
  id: string;
  user_id: string;
  source: ActivitySource;
  external_id: string | null;
  file_hash: string | null;
  name: string;
  sport_type: string;
  started_at: string;
  timezone: string | null;
  elapsed_time_s: number;
  moving_time_s: number;
  distance_m: number;
  distance_rounded?: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  min_elev_m: number | null;
  max_elev_m: number | null;
  avg_pace_s_km: number | null;
  avg_gap_s_km: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence_spm: number | null;
  avg_power_w: number | null;
  avg_stride_m: number | null;
  trimp: number | null;
  rtss: number | null;
  aerobic_decoupling_pct: number | null;
  bbox: Bbox | null;
  storage_path: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at?: string;
}

export interface ActivityStreamRecord {
  activity_id: string;
  user_id: string;
  points_json: StreamColumns;
  splits_km: Split[];
  best_efforts: BestEffort[];
  zones: ZoneSummary;
  grade_distribution?: GradeBucket[];
  created_at?: string;
  updated_at?: string;
}

export interface UserSettingsRecord {
  user_id: string;
  max_hr: number;
  rest_hr: number;
  threshold_pace_s_km: number;
  hr_zones: HrZoneDefinition[] | null;
  pace_zones: PaceZoneDefinition[] | null;
  min_moving_speed_ms: number;
  elev_smooth_window: number;
  elev_hysteresis_m: number;
  grade_window_m: number;
  units: Units;
  updated_at?: string;
}

/** Actividad + streams tal y como los consume la UI de detalle. */
export interface ActivityDetail {
  activity: ActivityRecord;
  streams: ActivityStreamRecord;
  isDemo?: boolean;
}
