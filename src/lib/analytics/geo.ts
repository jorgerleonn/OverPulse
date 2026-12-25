import type { Bbox } from "@/lib/analytics/types";

export const EARTH_RADIUS_M = 6_371_008.8;

/** Velocidad máxima plausible corriendo (m/s): 12 m/s ≈ 2:18 min/km. */
export const MAX_RUNNING_SPEED_MS = 12;

const DEG_TO_RAD = Math.PI / 180;

export function isValidLatLon(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/** Distancia ortodrómica (Haversine) en metros entre dos coordenadas. */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if (!isValidLatLon(lat1, lon1) || !isValidLatLon(lat2, lon2)) return 0;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a = sinDLat * sinDLat + Math.cos(phi1) * Math.cos(phi2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Distancia acumulada estimada solo con GPS. Los saltos imposibles
 * (> maxSpeedMs) se ignoran para no inflar el kilometraje.
 */
export function cumulativeGpsDistance(
  t: ArrayLike<number>,
  lat: ArrayLike<number | null>,
  lon: ArrayLike<number | null>,
  maxSpeedMs: number = MAX_RUNNING_SPEED_MS,
): { cumulative: number[]; segmentMeters: number[] } {
  const n = Math.min(t.length, lat.length, lon.length);
  const cumulative = new Array<number>(n).fill(0);
  const segmentMeters = new Array<number>(n).fill(0);

  for (let i = 1; i < n; i += 1) {
    const dt = t[i] - t[i - 1];
    let step = 0;
    if (dt > 0 && isValidLatLon(lat[i - 1], lon[i - 1]) && isValidLatLon(lat[i], lon[i])) {
      const distance = haversineMeters(lat[i - 1]!, lon[i - 1]!, lat[i]!, lon[i]!);
      const speed = distance / dt;
      if (Number.isFinite(speed) && speed <= maxSpeedMs) {
        step = distance;
      }
    }
    segmentMeters[i] = step;
    cumulative[i] = cumulative[i - 1] + step;
  }

  return { cumulative, segmentMeters };
}

/** Bounding box de las coordenadas válidas, o `null` si no hay suficientes. */
export function computeBbox(
  lat: ArrayLike<number | null>,
  lon: ArrayLike<number | null>,
): Bbox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let count = 0;
  const n = Math.min(lat.length, lon.length);

  for (let i = 0; i < n; i += 1) {
    if (!isValidLatLon(lat[i], lon[i])) continue;
    const la = lat[i] as number;
    const lo = lon[i] as number;
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
    if (lo < minLon) minLon = lo;
    if (lo > maxLon) maxLon = lo;
    count += 1;
  }

  if (count < 2) return null;
  return { minLat, maxLat, minLon, maxLon };
}

export interface GeoJsonLineString {
  type: "LineString";
  coordinates: [number, number][];
}

/**
 * Convierte la polilínea (lat/lon) en GeoJSON LineString [lon, lat].
 * Omite puntos inválidos y coordenadas consecutivas idénticas.
 */
export function buildLineStringGeoJson(
  lat: ArrayLike<number | null>,
  lon: ArrayLike<number | null>,
  options?: { maxPoints?: number },
): GeoJsonLineString | null {
  const n = Math.min(lat.length, lon.length);
  const coordinates: [number, number][] = [];
  const maxPoints = options?.maxPoints && options.maxPoints > 1 ? Math.floor(options.maxPoints) : null;

  for (let i = 0; i < n; i += 1) {
    if (!isValidLatLon(lat[i], lon[i])) continue;
    const point: [number, number] = [lon[i] as number, lat[i] as number];
    const prev = coordinates[coordinates.length - 1];
    if (prev && Math.abs(prev[0] - point[0]) < 1e-9 && Math.abs(prev[1] - point[1]) < 1e-9) {
      continue;
    }
    coordinates.push(point);
  }

  if (coordinates.length < 2) return null;

  if (maxPoints && coordinates.length > maxPoints) {
    const stride = (coordinates.length - 1) / (maxPoints - 1);
    const sampled: [number, number][] = [];
    for (let k = 0; k < maxPoints; k += 1) {
      sampled.push(coordinates[Math.round(k * stride)]);
    }
    return { type: "LineString", coordinates: sampled };
  }

  return { type: "LineString", coordinates };
}
