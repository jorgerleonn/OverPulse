import type { Units } from "@/lib/analytics/types";

/* -------------------------------------------------------------------------- */
/* Números y duraciones                                                       */
/* -------------------------------------------------------------------------- */

const numberFormatters = new Map<string, Intl.NumberFormat>();

function numberFormatter(minDigits: number, maxDigits: number): Intl.NumberFormat {
  const key = `${minDigits}:${maxDigits}`;
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("es-ES", {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    });
    numberFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return numberFormatter(digits, digits).format(value);
}

export function formatDecimal(value: number | null | undefined, maxDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return numberFormatter(0, maxDigits).format(value);
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  return `${formatNumber(rounded, digits)} %`;
}

export function formatPercentSigned(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${formatNumber(rounded, digits)} %`;
}

/** Segundos → "m:ss" o "h:mm:ss" (para ritmos y tiempos de split). */
export function formatClock(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds)) {
    return "—";
  }
  const rounded = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDuration(totalSeconds: number | null | undefined): string {
  return formatClock(totalSeconds);
}

/** Duración legible compacta: "1 h 42 min", "42 min", "38 s". */
export function formatDurationCompact(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds)) {
    return "—";
  }
  const rounded = Math.max(0, Math.round(totalSeconds));
  if (rounded < 60) return `${rounded} s`;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${formatNumber(hours)} h ${minutes} min` : `${formatNumber(hours)} h`;
  }
  return `${minutes} min`;
}

/* -------------------------------------------------------------------------- */
/* Ritmo                                                                      */
/* -------------------------------------------------------------------------- */

/** Convierte s/km a s/mi cuando la unidad es milla. */
export function paceForUnit(secondsPerKm: number, units: Units): number {
  return units === "mi" ? secondsPerKm * 1.609344 : secondsPerKm;
}

export function formatPaceValue(
  secondsPerKm: number | null | undefined,
  units: Units = "km",
): string {
  if (secondsPerKm === null || secondsPerKm === undefined || !Number.isFinite(secondsPerKm)) {
    return "—";
  }
  return formatClock(paceForUnit(secondsPerKm, units));
}

export function formatPace(
  secondsPerKm: number | null | undefined,
  units: Units = "km",
  withUnit = true,
): string {
  const value = formatPaceValue(secondsPerKm, units);
  if (!withUnit) return value;
  return value === "—" ? value : `${value} /${units}`;
}

/** "4:30" → 270 s/km. Acepta "4:30", "45:00" o "1:02:30". */
export function parsePaceToSecondsPerKm(input: string): number | null {
  const clean = input.trim().toLowerCase().replace(/\/?(km|mi|mill[aá]s?)$/i, "").trim();
  if (!clean) return null;
  const parts = clean.split(":").map((part) => Number(part.replace(",", ".")));
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null;

  let seconds: number;
  if (parts.length === 2) {
    const [minutes, secs] = parts;
    if (secs >= 60) return null;
    seconds = minutes * 60 + secs;
  } else if (parts.length === 3) {
    const [hours, minutes, secs] = parts;
    if (minutes >= 60 || secs >= 60) return null;
    seconds = hours * 3600 + minutes * 60 + secs;
  } else if (parts.length === 1) {
    // Minutos decimales: "4.5" → 4:30
    seconds = parts[0] * 60;
  } else {
    return null;
  }

  if (seconds < 120 || seconds > 1200) return null;
  return Math.round(seconds);
}

/* -------------------------------------------------------------------------- */
/* Distancias                                                                 */
/* -------------------------------------------------------------------------- */

const KM_PER_MILE = 1.609344;

export function distanceInUnits(meters: number, units: Units = "km"): number {
  return units === "mi" ? meters / 1000 / KM_PER_MILE : meters / 1000;
}

export function formatDistanceValue(
  meters: number | null | undefined,
  units: Units = "km",
  digits = 2,
): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return "—";
  if (Math.abs(meters) < 1000 && units === "km") {
    return formatNumber(Math.round(meters));
  }
  return formatNumber(distanceInUnits(meters, units), digits);
}

export function formatDistance(
  meters: number | null | undefined,
  units: Units = "km",
  digits = 2,
): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return "—";
  if (Math.abs(meters) < 1000 && units === "km") {
    return `${formatNumber(Math.round(meters))} m`;
  }
  return `${formatDistanceValue(meters, units, digits)} ${units}`;
}

export function formatElevation(meters: number | null | undefined, signed = false): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return "—";
  const rounded = Math.round(meters);
  const sign = signed && rounded > 0 ? "+" : "";
  return `${sign}${formatNumber(rounded)} m`;
}

/* -------------------------------------------------------------------------- */
/* Fechas (siempre en UTC para evitar desajustes de hidratación)              */
/* -------------------------------------------------------------------------- */

const MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

const WEEKDAYS_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

function toDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function utcDateKey(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}

/** Clave `YYYY-MM-DD` en UTC para inputs `type="date"`. */
export function dateInputValue(value: string | number | Date): string {
  return utcDateKey(value);
}

export function formatDateShort(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatDateMedium(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return `${WEEKDAYS_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatTime(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

export function formatDateTime(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return `${formatDateShort(date)} · ${formatTime(date)} UTC`;
}

export function formatMonthShort(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return MONTHS_SHORT[date.getUTCMonth()];
}

export function formatMonthYear(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return `${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatYear(value: string | number | Date): string {
  const date = toDate(value);
  return date ? String(date.getUTCFullYear()) : "—";
}

export function startOfUtcWeek(date: Date): Date {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = copy.getUTCDay(); // 0 = domingo
  const diff = (day + 6) % 7; // lunes = inicio
  copy.setUTCDate(copy.getUTCDate() - diff);
  return copy;
}

export function addUtcDaysDate(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/* -------------------------------------------------------------------------- */
/* Deportes                                                                   */
/* -------------------------------------------------------------------------- */

const SPORT_LABELS: Record<string, string> = {
  running: "Carrera",
  trail_running: "Trail running",
  treadmill_running: "Cinta",
  track_running: "Pista",
  cycling: "Ciclismo",
  mountain_biking: "BTT",
  gravel_cycling: "Gravel",
  swimming: "Natación",
  walking: "Caminata",
  hiking: "Senderismo",
  other: "Otro",
};

export function sportLabel(sportType: string | null | undefined): string {
  if (!sportType) return "Actividad";
  return SPORT_LABELS[sportType] ?? sportType.replace(/_/g, " ");
}

export function sportFamilyOf(sportType: string | null | undefined): string {
  const value = (sportType ?? "").toLowerCase();
  if (value.includes("run") || value === "running") return "run";
  if (value.includes("cycl") || value.includes("rid") || value.includes("bik")) return "ride";
  if (value.includes("swim")) return "swim";
  if (value.includes("walk")) return "walk";
  if (value.includes("hik")) return "hike";
  return "other";
}

export function isRunningSport(sportType: string | null | undefined): boolean {
  return sportFamilyOf(sportType) === "run";
}

export function defaultActivityName(sportType: string, startedAtIso: string): string {
  const date = toDate(startedAtIso);
  const label = sportLabel(sportType);
  if (!date) return label;
  return `${label} · ${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]}`;
}

export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Sanitiza un nombre para usarlo como archivo en Storage. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "archivo.fit";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return (cleaned || "archivo.fit").slice(0, 120);
}
