import type { RawStreamPoint } from "@/lib/analytics/types";
import { familyFromSportType, normalizeSportType } from "@/lib/fit/normalize-fit";

/* --------------------------------------------------------------------------
 * Normalización de streams de Strava al esquema canónico de OverPulse.
 * (Funciones puras, sin red ni base de datos.)
 * -------------------------------------------------------------------------- */

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Deporte canónico a partir de `sport_type` / `type` de Strava. */
export function normalizeStravaSport(activity: {
  sport_type?: unknown;
  type?: unknown;
}): string {
  const primary = normalizeSportType(activity.sport_type);
  if (familyFromSportType(primary) !== "other") return primary;
  const fallback = normalizeSportType(activity.type);
  return familyFromSportType(fallback) !== "other" ? fallback : primary;
}

/**
 * Extrae el array `data` de un stream. Soporta:
 * - `{ time: { data: [...] } }` (key_by_type=true)
 * - `[ { type: "time", data: [...] } ]` (respuesta clásica en array)
 * - `{ time: [...] }` (por si ya viene desempaquetado)
 */
export function extractStravaStreamData(streams: unknown, key: string): unknown[] | null {
  if (!streams) return null;

  if (Array.isArray(streams)) {
    for (const entry of streams) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as { type?: unknown; data?: unknown };
      if (record.type === key && Array.isArray(record.data)) return record.data;
    }
    return null;
  }

  if (typeof streams !== "object") return null;
  const value = (streams as Record<string, unknown>)[key];
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const data = (value as { data?: unknown }).data;
    if (Array.isArray(data)) return data;
  }
  return null;
}

function medianPositive(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface NormalizedStravaStreams {
  points: RawStreamPoint[];
  warnings: string[];
  /** true si se convirtió cadencia de zancadas/min a pasos/min. */
  cadenceConverted: boolean;
}

/**
 * Convierte streams de Strava en `RawStreamPoint[]`:
 * - `latlng` → lat/lon; `distance`, `altitude`, `heartrate`, `cadence`,
 *   `watts`, `velocity_smooth` → columnas canónicas.
 * - La cadencia de carrera de Strava puede venir en zancadas/min (≈85-95) o
 *   pasos/min (≈170-185). Si la mediana de valores positivos es ≤ 120 en una
 *   carrera, se duplica (misma convención que el FIT de Garmin).
 */
export function stravaStreamsToRawPoints(
  streams: unknown,
  sportType: string,
): NormalizedStravaStreams {
  const warnings: string[] = [];
  const time = extractStravaStreamData(streams, "time");
  if (!time || time.length < 2) {
    return {
      points: [],
      warnings: ["El stream de Strava no contiene una serie temporal utilizable."],
      cadenceConverted: false,
    };
  }

  const latlng = extractStravaStreamData(streams, "latlng");
  const distance = extractStravaStreamData(streams, "distance");
  const altitude = extractStravaStreamData(streams, "altitude");
  const heartrate = extractStravaStreamData(streams, "heartrate");
  const cadence = extractStravaStreamData(streams, "cadence");
  const watts = extractStravaStreamData(streams, "watts");
  const velocity = extractStravaStreamData(streams, "velocity_smooth");

  const n = time.length;
  const rawCadences: (number | null)[] = new Array(n).fill(null);
  const candidates: Array<{ index: number; point: RawStreamPoint }> = [];

  for (let i = 0; i < n; i += 1) {
    const tValue = finiteNumber(time[i]);
    if (tValue === null) continue;

    let lat: number | null = null;
    let lon: number | null = null;
    const pair = latlng?.[i];
    if (Array.isArray(pair) && pair.length >= 2) {
      const la = finiteNumber(pair[0]);
      const lo = finiteNumber(pair[1]);
      if (la !== null && lo !== null && la >= -90 && la <= 90 && lo >= -180 && lo <= 180) {
        lat = la;
        lon = lo;
      }
    }

    const dist = finiteNumber(distance?.[i]);
    const alt = finiteNumber(altitude?.[i]);
    const hrRaw = finiteNumber(heartrate?.[i]);
    const cadRaw = finiteNumber(cadence?.[i]);
    const pwrRaw = finiteNumber(watts?.[i]);
    const speedRaw = finiteNumber(velocity?.[i]);

    const hr = hrRaw !== null && hrRaw > 0 ? hrRaw : null;
    const cad = cadRaw !== null && cadRaw >= 0 ? cadRaw : null;
    const pwr = pwrRaw !== null && pwrRaw >= 0 ? pwrRaw : null;
    const speed = speedRaw !== null && speedRaw >= 0 ? speedRaw : null;

    const useful =
      lat !== null ||
      lon !== null ||
      (dist !== null && dist >= 0) ||
      alt !== null ||
      hr !== null ||
      cad !== null ||
      pwr !== null;
    if (!useful) continue;

    rawCadences[i] = cad;
    candidates.push({
      index: i,
      point: {
        t: tValue,
        lat,
        lon,
        dist: dist !== null && dist >= 0 ? dist : null,
        alt,
        hr,
        cad,
        pwr,
        speed,
      },
    });
  }

  const isRun = familyFromSportType(sportType) === "run";
  const positiveCadences: number[] = [];
  if (isRun) {
    for (const entry of candidates) {
      const value = rawCadences[entry.index];
      if (value !== null && value > 0) positiveCadences.push(value);
    }
  }
  const medianCadence = isRun ? medianPositive(positiveCadences) : null;
  const cadenceConverted = medianCadence !== null && medianCadence <= 120;

  const points = candidates.map(({ point }) => {
    if (!cadenceConverted || point.cad === null || point.cad === undefined) return point;
    return { ...point, cad: Math.round(point.cad * 2 * 10) / 10 };
  });

  if (points.length > 0 && latlng === null) {
    warnings.push("La actividad de Strava no incluye stream GPS (latlng).");
  }
  if (points.length === 0) {
    warnings.push("Los streams de Strava no contenían muestras con datos utilizables.");
  }

  return { points, warnings, cadenceConverted };
}
