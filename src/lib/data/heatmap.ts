import "server-only";
import type { Feature, LineString } from "geojson";
import type { Bbox } from "@/lib/analytics/types";
import { haversineMeters, isValidLatLon } from "@/lib/analytics/geo";
import type { Viewer } from "@/lib/auth";
import { query as dbQuery } from "@/lib/db";
import { getDemoDataset } from "@/lib/demo/data";
import { isDatabaseConfigured } from "@/lib/env";
import { utcDateKey } from "@/lib/format";
import {
  EMPTY_HEATMAP,
  type HeatmapFeatureCollection,
  type HeatmapFeatureProperties,
} from "@/lib/heatmap";

export interface HeatmapQuery {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  dateFrom: string | null;
  dateTo: string | null;
  minDistanceKm: number | null;
  maxDistanceKm: number | null;
  minElevationM: number | null;
  maxElevationM: number | null;
  sportType: string | null;
  limit: number;
}

/** Simplificación aproximada a ~12 m para el heatmap de demostración. */
function simplifyDemoLine(
  lat: (number | null)[],
  lon: (number | null)[],
  minSpacingM = 12,
): [number, number][] {
  const coords: [number, number][] = [];
  let lastKept: [number, number] | null = null;
  let lastValid: [number, number] | null = null;
  const count = Math.min(lat.length, lon.length);

  for (let i = 0; i < count; i += 1) {
    if (!isValidLatLon(lat[i], lon[i])) continue;
    const point: [number, number] = [lon[i] as number, lat[i] as number];
    lastValid = point;
    if (!lastKept) {
      coords.push(point);
      lastKept = point;
      continue;
    }
    const distance = haversineMeters(lastKept[1], lastKept[0], point[1], point[0]);
    if (distance >= minSpacingM) {
      coords.push(point);
      lastKept = point;
    }
  }

  if (lastValid) {
    const last = coords[coords.length - 1];
    if (!last || last[0] !== lastValid[0] || last[1] !== lastValid[1]) {
      coords.push(lastValid);
    }
  }

  return coords;
}

function bboxIntersects(a: Bbox | null, q: HeatmapQuery): boolean {
  if (!a) return false;
  return !(
    a.maxLat < q.minLat ||
    a.minLat > q.maxLat ||
    a.maxLon < q.minLon ||
    a.minLon > q.maxLon
  );
}

/**
 * Mismo contrato que la función SQL `get_heatmap_geojson` pero sobre el
 * dataset demo. Aplica bbox + filtros y simplifica las trazadas a ~12 m.
 */
function buildDemoHeatmap(query: HeatmapQuery): HeatmapFeatureCollection {
  const dataset = getDemoDataset();
  const features: Feature<LineString, HeatmapFeatureProperties>[] = [];

  for (const activity of dataset.activities) {
    if (features.length >= query.limit) break;
    if (!bboxIntersects(activity.bbox, query)) continue;

    const startedKey = utcDateKey(activity.started_at);
    if (query.dateFrom && startedKey < query.dateFrom) continue;
    if (query.dateTo && startedKey > query.dateTo) continue;
    if (query.minDistanceKm !== null && activity.distance_m < query.minDistanceKm * 1000) continue;
    if (query.maxDistanceKm !== null && activity.distance_m > query.maxDistanceKm * 1000) continue;
    if (query.minElevationM !== null && activity.elevation_gain_m < query.minElevationM) continue;
    if (query.maxElevationM !== null && activity.elevation_gain_m > query.maxElevationM) continue;
    if (query.sportType && activity.sport_type !== query.sportType) continue;

    const detail = dataset.details.get(activity.id);
    if (!detail) continue;
    const columns = detail.streams.points_json;
    const coordinates = simplifyDemoLine(columns.lat, columns.lon, 12);
    if (coordinates.length < 2) continue;

    features.push({
      type: "Feature",
      id: activity.id,
      geometry: { type: "LineString", coordinates },
      properties: {
        id: activity.id,
        name: activity.name,
        sport_type: activity.sport_type,
        started_at: activity.started_at,
        distance_m: activity.distance_m,
        elevation_gain_m: activity.elevation_gain_m,
      },
    });
  }

  return { type: "FeatureCollection", features };
}

function normalizeCollection(data: unknown): HeatmapFeatureCollection {
  if (
    data &&
    typeof data === "object" &&
    (data as { type?: unknown }).type === "FeatureCollection" &&
    Array.isArray((data as { features?: unknown }).features)
  ) {
    return data as HeatmapFeatureCollection;
  }
  return EMPTY_HEATMAP;
}

/**
 * Devuelve las geometrías simplificadas que intersectan el viewport y cumplen
 * los filtros. En producción llama a la función PostGIS `get_heatmap_geojson`
 * con el `user_id` de la sesión; en modo demo filtra el dataset sintético.
 */
export async function getHeatmapFeatures(
  viewer: Viewer,
  query: HeatmapQuery,
): Promise<HeatmapFeatureCollection> {
  if (viewer.isDemo || !isDatabaseConfigured()) {
    return buildDemoHeatmap(query);
  }

  const rows = await dbQuery<{ geojson: unknown }>(
    `select public.get_heatmap_geojson(
              $1::uuid, $2::double precision, $3::double precision,
              $4::double precision, $5::double precision,
              $6::timestamptz, $7::timestamptz,
              $8::double precision, $9::double precision,
              $10::double precision, $11::double precision,
              $12::text, $13::integer
            ) as geojson`,
    [
      viewer.userId,
      query.minLat,
      query.maxLat,
      query.minLon,
      query.maxLon,
      query.dateFrom ? `${query.dateFrom}T00:00:00.000Z` : null,
      query.dateTo ? `${query.dateTo}T23:59:59.999Z` : null,
      query.minDistanceKm !== null ? query.minDistanceKm * 1000 : null,
      query.maxDistanceKm !== null ? query.maxDistanceKm * 1000 : null,
      query.minElevationM,
      query.maxElevationM,
      query.sportType,
      query.limit,
    ],
  );

  return normalizeCollection(rows[0]?.geojson ?? null);
}
