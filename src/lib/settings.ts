import type {
  AnalyticsSettings,
  HrZoneDefinition,
  PaceZoneDefinition,
  Units,
  UserSettingsRecord,
} from "@/lib/analytics/types";

export const HR_ZONE_NAMES = [
  "Recuperación",
  "Aeróbico",
  "Tempo",
  "Umbral",
  "VO₂ máx",
] as const;

export const PACE_ZONE_NAMES = [
  "Recuperación",
  "Aeróbico",
  "Tempo",
  "Umbral",
  "VO₂ máx",
] as const;

export const DEFAULT_USER_SETTINGS: Omit<UserSettingsRecord, "user_id" | "updated_at"> = {
  max_hr: 190,
  rest_hr: 55,
  threshold_pace_s_km: 270,
  hr_zones: null,
  pace_zones: null,
  min_moving_speed_ms: 0.8,
  elev_smooth_window: 5,
  elev_hysteresis_m: 2,
  grade_window_m: 30,
  units: "km",
};

/**
 * Zonas de FC por Karvonen (5 zonas sobre la reserva cardiaca).
 * La zona 5 queda abierta por arriba.
 */
export function buildHrZones(maxHr: number, restHr: number): HrZoneDefinition[] {
  const max = Math.max(120, Math.round(maxHr));
  const rest = Math.min(Math.max(30, Math.round(restHr)), max - 40);
  const reserve = max - rest;
  const cut = (pct: number) => Math.round(rest + reserve * pct);

  return [
    { name: HR_ZONE_NAMES[0], min: cut(0.5), max: cut(0.6) },
    { name: HR_ZONE_NAMES[1], min: cut(0.6), max: cut(0.7) },
    { name: HR_ZONE_NAMES[2], min: cut(0.7), max: cut(0.8) },
    { name: HR_ZONE_NAMES[3], min: cut(0.8), max: cut(0.9) },
    { name: HR_ZONE_NAMES[4], min: cut(0.9), max: null },
  ];
}

/**
 * Zonas de ritmo derivadas del ritmo umbral (s/km). Los ritmos más bajos
 * (más rápidos) corresponden a zonas superiores.
 */
export function buildPaceZones(thresholdPaceSPerKm: number): PaceZoneDefinition[] {
  const t = Math.max(150, thresholdPaceSPerKm);
  const r = (value: number) => Math.round(value * 10) / 10;
  return [
    { name: PACE_ZONE_NAMES[0], minPaceSPerKm: r(t * 1.29), maxPaceSPerKm: null },
    { name: PACE_ZONE_NAMES[1], minPaceSPerKm: r(t * 1.14), maxPaceSPerKm: r(t * 1.29) },
    { name: PACE_ZONE_NAMES[2], minPaceSPerKm: r(t * 1.06), maxPaceSPerKm: r(t * 1.14) },
    { name: PACE_ZONE_NAMES[3], minPaceSPerKm: r(t * 1.0), maxPaceSPerKm: r(t * 1.06) },
    { name: PACE_ZONE_NAMES[4], minPaceSPerKm: null, maxPaceSPerKm: r(t * 1.0) },
  ];
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeHrZones(
  zones: HrZoneDefinition[] | null | undefined,
  maxHr: number,
  restHr: number,
): HrZoneDefinition[] {
  if (!Array.isArray(zones) || zones.length !== 5) return buildHrZones(maxHr, restHr);
  return zones.map((zone, index) => ({
    name: zone?.name || HR_ZONE_NAMES[index],
    min: clampNumber(zone?.min, 0, 60, 250),
    max: zone?.max === null || zone?.max === undefined ? null : clampNumber(zone.max, 0, 60, 250),
  }));
}

function normalizePaceZones(
  zones: PaceZoneDefinition[] | null | undefined,
  thresholdPace: number,
): PaceZoneDefinition[] {
  if (!Array.isArray(zones) || zones.length !== 5) return buildPaceZones(thresholdPace);
  return zones.map((zone, index) => ({
    name: zone?.name || PACE_ZONE_NAMES[index],
    minPaceSPerKm:
      zone?.minPaceSPerKm === null || zone?.minPaceSPerKm === undefined
        ? null
        : clampNumber(zone.minPaceSPerKm, thresholdPace, 120, 1200),
    maxPaceSPerKm:
      zone?.maxPaceSPerKm === null || zone?.maxPaceSPerKm === undefined
        ? null
        : clampNumber(zone.maxPaceSPerKm, thresholdPace, 120, 1200),
  }));
}

function normalizeUnits(value: unknown): Units {
  return value === "mi" ? "mi" : "km";
}

/** Completa, valida y normaliza unos ajustes parciales. Función pura. */
export function resolveEngineSettings(overrides?: Partial<AnalyticsSettings> | null): AnalyticsSettings {
  const o = overrides ?? {};
  const maxHr = clampNumber(o.maxHr, 190, 120, 240);
  const restHr = clampNumber(o.restHr, 55, 30, maxHr - 40);
  const thresholdPaceSPerKm = clampNumber(o.thresholdPaceSPerKm, 270, 150, 900);
  const rawWindow = Math.round(clampNumber(o.elevSmoothWindow, 5, 1, 51));
  const elevSmoothWindow = rawWindow % 2 === 0 ? rawWindow + 1 : rawWindow;

  return {
    maxHr,
    restHr,
    thresholdPaceSPerKm,
    minMovingSpeedMs: clampNumber(o.minMovingSpeedMs, 0.8, 0.1, 3),
    elevSmoothWindow,
    elevHysteresisM: clampNumber(o.elevHysteresisM, 2, 0, 20),
    gradeWindowM: clampNumber(o.gradeWindowM, 30, 5, 250),
    units: normalizeUnits(o.units),
    hrZones: normalizeHrZones(o.hrZones, maxHr, restHr),
    paceZones: normalizePaceZones(o.paceZones, thresholdPaceSPerKm),
    gradeClamp: clampNumber(o.gradeClamp, 0.3, 0.05, 0.45),
  };
}

export const DEFAULT_ENGINE_SETTINGS: AnalyticsSettings = resolveEngineSettings();

/** Convierte una fila de `user_settings` (snake_case) a ajustes del motor. */
export function settingsRecordToEngine(
  record: Partial<UserSettingsRecord> | null | undefined,
): AnalyticsSettings {
  if (!record) return DEFAULT_ENGINE_SETTINGS;
  return resolveEngineSettings({
    maxHr: record.max_hr,
    restHr: record.rest_hr,
    thresholdPaceSPerKm: record.threshold_pace_s_km,
    hrZones: record.hr_zones,
    paceZones: record.pace_zones,
    minMovingSpeedMs: record.min_moving_speed_ms,
    elevSmoothWindow: record.elev_smooth_window,
    elevHysteresisM: record.elev_hysteresis_m,
    gradeWindowM: record.grade_window_m,
    units: record.units,
  });
}

/** Convierte ajustes del motor a columnas de `user_settings`. */
export function engineToSettingsRecord(
  userId: string,
  settings: AnalyticsSettings,
): Omit<UserSettingsRecord, "updated_at"> {
  const s = resolveEngineSettings(settings);
  return {
    user_id: userId,
    max_hr: Math.round(s.maxHr),
    rest_hr: Math.round(s.restHr),
    threshold_pace_s_km: s.thresholdPaceSPerKm,
    hr_zones: s.hrZones ?? buildHrZones(s.maxHr, s.restHr),
    pace_zones: s.paceZones ?? buildPaceZones(s.thresholdPaceSPerKm),
    min_moving_speed_ms: s.minMovingSpeedMs,
    elev_smooth_window: s.elevSmoothWindow,
    elev_hysteresis_m: s.elevHysteresisM,
    grade_window_m: s.gradeWindowM,
    units: s.units,
  };
}

/** Esquema Zod-friendly: objeto plano para formularios de ajustes. */
export interface SettingsFormValues {
  maxHr: number;
  restHr: number;
  thresholdPaceSPerKm: number;
  minMovingSpeedMs: number;
  elevSmoothWindow: number;
  elevHysteresisM: number;
  gradeWindowM: number;
  units: Units;
  hrZones: HrZoneDefinition[];
}

export function engineToFormValues(settings: AnalyticsSettings): SettingsFormValues {
  const s = resolveEngineSettings(settings);
  return {
    maxHr: s.maxHr,
    restHr: s.restHr,
    thresholdPaceSPerKm: s.thresholdPaceSPerKm,
    minMovingSpeedMs: s.minMovingSpeedMs,
    elevSmoothWindow: s.elevSmoothWindow,
    elevHysteresisM: s.elevHysteresisM,
    gradeWindowM: s.gradeWindowM,
    units: s.units,
    hrZones: s.hrZones ?? buildHrZones(s.maxHr, s.restHr),
  };
}
