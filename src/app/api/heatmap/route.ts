import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth";
import { getHeatmapFeatures, type HeatmapQuery } from "@/lib/data/heatmap";

class QueryError extends Error {}

function parseRequiredNumber(
  params: URLSearchParams,
  key: string,
  min: number,
  max: number,
): number {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") throw new QueryError(`Falta el parámetro ${key}.`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new QueryError(`El parámetro ${key} está fuera de rango.`);
  }
  return value;
}

function parseOptionalNumber(
  params: URLSearchParams,
  key: string,
  min: number,
  max: number,
): number | null {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new QueryError(`El parámetro ${key} está fuera de rango.`);
  }
  return value;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseOptionalDate(params: URLSearchParams, key: string): string | null {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return null;
  const value = raw.trim();
  if (!DATE_RE.test(value)) throw new QueryError(`El parámetro ${key} debe tener formato YYYY-MM-DD.`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime())) throw new QueryError(`El parámetro ${key} no es una fecha válida.`);
  return value;
}

function parseQuery(params: URLSearchParams): HeatmapQuery {
  const minLat = parseRequiredNumber(params, "minLat", -90, 90);
  const maxLat = parseRequiredNumber(params, "maxLat", -90, 90);
  const minLon = parseRequiredNumber(params, "minLon", -180, 180);
  const maxLon = parseRequiredNumber(params, "maxLon", -180, 180);
  if (minLat > maxLat || minLon > maxLon) {
    throw new QueryError("El bounding box no es válido (mínimo mayor que máximo).");
  }

  const dateFrom = parseOptionalDate(params, "from");
  const dateTo = parseOptionalDate(params, "to");
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new QueryError("El rango de fechas no es válido (from > to).");
  }

  const minDistanceKm = parseOptionalNumber(params, "minDistKm", 0, 500);
  const maxDistanceKm = parseOptionalNumber(params, "maxDistKm", 0, 500);
  if (minDistanceKm !== null && maxDistanceKm !== null && minDistanceKm > maxDistanceKm) {
    throw new QueryError("La distancia mínima no puede superar la máxima.");
  }

  const minElevationM = parseOptionalNumber(params, "minElevM", 0, 20_000);
  const maxElevationM = parseOptionalNumber(params, "maxElevM", 0, 20_000);
  if (minElevationM !== null && maxElevationM !== null && minElevationM > maxElevationM) {
    throw new QueryError("El desnivel mínimo no puede superar el máximo.");
  }

  const rawSport = params.get("sport");
  let sportType: string | null = null;
  if (rawSport !== null && rawSport.trim() !== "") {
    if (!/^[a-z0-9_]{1,40}$/i.test(rawSport.trim())) {
      throw new QueryError("El parámetro sport no es válido.");
    }
    sportType = rawSport.trim().toLowerCase();
  }

  const rawLimit = params.get("limit");
  let limit = 1000;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 2000) {
      throw new QueryError("El parámetro limit debe ser un entero entre 1 y 2000.");
    }
    limit = parsed;
  }

  return {
    minLat,
    maxLat,
    minLon,
    maxLon,
    dateFrom,
    dateTo,
    minDistanceKm,
    maxDistanceKm,
    minElevationM,
    maxElevationM,
    sportType,
    limit,
  };
}

/**
 * GET /api/heatmap?minLat&maxLat&minLon&maxLon&...&limit
 * Devuelve una FeatureCollection GeoJSON con las geometrías simplificadas
 * (`geom_simplified`) que intersectan el viewport y cumplen los filtros.
 */
export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  if (!viewer) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }

  let query: HeatmapQuery;
  try {
    query = parseQuery(request.nextUrl.searchParams);
  } catch (error) {
    if (error instanceof QueryError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Parámetros no válidos." }, { status: 400 });
  }

  try {
    const collection = await getHeatmapFeatures(viewer, query);
    return NextResponse.json(collection, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "No se pudieron cargar las rutas del mapa." },
      { status: 500 },
    );
  }
}
