import type { FeatureCollection, LineString } from "geojson";
import { hexToRgba } from "@/lib/theme";

/* --------------------------------------------------------------------------
 * Tipos y paletas compartidos del mapa de calor
 * -------------------------------------------------------------------------- */

export type HeatmapMode = "tracks" | "density";
export type HeatmapPaletteId = "orange" | "cyan" | "plasma";

export interface HeatmapFeatureProperties {
  id: string;
  name: string;
  sport_type: string;
  started_at: string;
  distance_m: number;
  elevation_gain_m: number;
}

export type HeatmapFeatureCollection = FeatureCollection<LineString, HeatmapFeatureProperties>;

export const EMPTY_HEATMAP: HeatmapFeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export interface HeatmapPalette {
  id: HeatmapPaletteId;
  label: string;
  /** Color de la línea en modo trazados. */
  lineColor: string;
  /** Halo/neón y color base en modo densidad. */
  glowColor: string;
  /** Color de muestra para los selectores. */
  swatch: string;
  /** Rampa de densidad (heatmap-density 0 → 1). */
  heatRamp: readonly [string, string, string, string, string, string];
  /** Gradiente CSS equivalente para la leyenda. */
  gradientCss: string;
}

export const HEATMAP_PALETTES: Record<HeatmapPaletteId, HeatmapPalette> = {
  orange: {
    id: "orange",
    label: "Naranja Strava",
    lineColor: "#ff7a33",
    glowColor: "#fc5200",
    swatch: "#fc5200",
    heatRamp: [
      "rgba(252,82,0,0)",
      "rgba(124,45,18,0.55)",
      "rgba(220,70,10,0.82)",
      "rgba(251,146,60,0.93)",
      "rgba(253,224,71,0.97)",
      "rgba(255,255,255,1)",
    ],
    gradientCss: "linear-gradient(90deg, #3b0d00 0%, #c2410c 28%, #fb923c 52%, #fde047 78%, #ffffff 100%)",
  },
  cyan: {
    id: "cyan",
    label: "Cian neón",
    lineColor: "#67e8f9",
    glowColor: "#22d3ee",
    swatch: "#22d3ee",
    heatRamp: [
      "rgba(34,211,238,0)",
      "rgba(8,51,68,0.55)",
      "rgba(8,145,178,0.82)",
      "rgba(34,211,238,0.93)",
      "rgba(165,243,252,0.97)",
      "rgba(255,255,255,1)",
    ],
    gradientCss: "linear-gradient(90deg, #083344 0%, #0e7490 28%, #22d3ee 52%, #a5f3fc 78%, #ffffff 100%)",
  },
  plasma: {
    id: "plasma",
    label: "Plasma / fuego",
    lineColor: "#f0abfc",
    glowColor: "#d946ef",
    swatch: "#d946ef",
    heatRamp: [
      "rgba(88,28,135,0)",
      "rgba(59,7,100,0.55)",
      "rgba(126,34,206,0.82)",
      "rgba(217,70,239,0.93)",
      "rgba(250,204,21,0.97)",
      "rgba(255,255,255,1)",
    ],
    gradientCss: "linear-gradient(90deg, #2e1065 0%, #7e22ce 28%, #d946ef 52%, #facc15 78%, #ffffff 100%)",
  },
};

export const HEATMAP_PALETTE_LIST: readonly HeatmapPalette[] = [
  HEATMAP_PALETTES.orange,
  HEATMAP_PALETTES.cyan,
  HEATMAP_PALETTES.plasma,
];

function mixHexWithWhite(hex: string, amount: number): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return "#ffffff";
  const mix = (channel: number) =>
    Math.round(channel + (255 - channel) * Math.max(0, Math.min(1, amount)));
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** Paleta principal derivada del color de acento activo (modo Trazados y Densidad). */
export function buildAccentHeatmapPalette(accentHex: string): HeatmapPalette {
  const lightAccent = mixHexWithWhite(accentHex, 0.55);
  return {
    id: "orange",
    label: "Acento",
    lineColor: accentHex,
    glowColor: accentHex,
    swatch: accentHex,
    heatRamp: [
      hexToRgba(accentHex, 0),
      hexToRgba(accentHex, 0.5),
      hexToRgba(accentHex, 0.78),
      hexToRgba(accentHex, 0.92),
      hexToRgba(lightAccent, 0.97),
      "rgba(255,255,255,1)",
    ],
    gradientCss: `linear-gradient(90deg, ${hexToRgba(accentHex, 0.3)} 0%, ${accentHex} 45%, ${lightAccent} 78%, #ffffff 100%)`,
  };
}

/** Devuelve la paleta efectiva: la primera ("orange") sigue el acento activo. */
export function getHeatmapPalette(
  id: HeatmapPaletteId,
  accentHex: string,
  theme: "light" | "dark",
): HeatmapPalette {
  if (id === "orange") {
    const palette = buildAccentHeatmapPalette(accentHex);
    // En tema claro el halo necesita algo más de cuerpo sobre el mapa Positron.
    if (theme === "light") {
      return { ...palette, glowColor: mixHexWithWhite(accentHex, 0.2) };
    }
    return palette;
  }
  return HEATMAP_PALETTES[id];
}

/** Punto [longitud, latitud] en el orden GeoJSON. */
export type HeatmapPosition = [number, number];

const MAX_CORNER_CUT_M = 18;
const EARTH_M_PER_DEG_LAT = 110_540;
const EARTH_M_PER_DEG_LON_EQ = 111_320;

function approxDistanceMeters(a: readonly number[], b: readonly number[]): number {
  const midLatRad = ((a[1] + b[1]) * Math.PI) / 360;
  const dx = (a[0] - b[0]) * EARTH_M_PER_DEG_LON_EQ * Math.cos(midLatRad);
  const dy = (a[1] - b[1]) * EARTH_M_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

/**
 * Suaviza una polilínea (GeoJSON LineString) redondeando cada esquina de forma
 * local: sustituye cada vértice interior por una curva de Bézier cuadrática
 * entre dos puntos situados como máximo a 18 m del vértice (o a medio tramo si
 * el segmento es más corto). Así las rectas largas no se deforman ni las
 * curvas simplificadas se ven como segmentos rectos.
 *
 * Conserva los extremos, no produce sobreoscilaciones y mantiene la curva
 * dentro del convex hull local de los puntos.
 *
 * `samplesPerCorner`: puntos generados por cada curva (2 por defecto).
 */
export function smoothLineCoordinates(
  coordinates: ReadonlyArray<readonly number[]>,
  samplesPerCorner = 2,
): HeatmapPosition[] {
  const samples = Math.max(1, Math.floor(samplesPerCorner));
  if (!Array.isArray(coordinates) || coordinates.length < 3 || samples < 2) {
    return coordinates
      .filter((point) => Array.isArray(point) && point.length >= 2)
      .map((point) => [point[0], point[1]]);
  }

  // Elimina puntos no finitos y duplicados consecutivos (muy frecuentes tras
  // simplificar o al rellenar huecos de GPS).
  const points: HeatmapPosition[] = [];
  for (const point of coordinates) {
    if (!point || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      continue;
    }
    const previous = points[points.length - 1];
    if (previous && Math.abs(previous[0] - point[0]) < 1e-12 && Math.abs(previous[1] - point[1]) < 1e-12) {
      continue;
    }
    points.push([point[0], point[1]]);
  }
  if (points.length < 3 || samples < 2) return points;

  const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
  const output: HeatmapPosition[] = [points[0]];

  const pushPoint = (lon: number, lat: number) => {
    const roundedLon = round6(lon);
    const roundedLat = round6(lat);
    const last = output[output.length - 1];
    if (
      last &&
      Math.abs(last[0] - roundedLon) < 1e-9 &&
      Math.abs(last[1] - roundedLat) < 1e-9
    ) {
      return;
    }
    output.push([roundedLon, roundedLat]);
  };

  for (let i = 1; i < points.length - 1; i += 1) {
    const previous = points[i - 1];
    const current = points[i];
    const next = points[i + 1];

    const distanceIn = approxDistanceMeters(previous, current);
    const distanceOut = approxDistanceMeters(current, next);
    if (distanceIn < 1e-6 || distanceOut < 1e-6) continue;

    // Radio de redondeo acotado: nunca más de 18 m ni más de medio segmento.
    const cutIn = Math.min(distanceIn * 0.5, MAX_CORNER_CUT_M);
    const cutOut = Math.min(distanceOut * 0.5, MAX_CORNER_CUT_M);

    const startLon = current[0] + ((previous[0] - current[0]) * cutIn) / distanceIn;
    const startLat = current[1] + ((previous[1] - current[1]) * cutIn) / distanceIn;
    const endLon = current[0] + ((next[0] - current[0]) * cutOut) / distanceOut;
    const endLat = current[1] + ((next[1] - current[1]) * cutOut) / distanceOut;

    // Inicio de la curva (une con la recta anterior).
    pushPoint(startLon, startLat);

    // Curva de Bézier cuadrática: start → control (current) → end.
    for (let step = 1; step <= samples; step += 1) {
      const t = step / samples;
      const inverse = 1 - t;
      const lon =
        inverse * inverse * startLon +
        2 * inverse * t * current[0] +
        t * t * endLon;
      const lat =
        inverse * inverse * startLat +
        2 * inverse * t * current[1] +
        t * t * endLat;
      pushPoint(lon, lat);
    }
  }

  const last = points[points.length - 1];
  pushPoint(last[0], last[1]);
  return output;
}

/** Aplica el suavizado a todas las LineString de una FeatureCollection. */
export function smoothHeatmapCollection(
  collection: HeatmapFeatureCollection,
): HeatmapFeatureCollection {
  if (!collection.features || collection.features.length === 0) return collection;
  return {
    ...collection,
    features: collection.features.map((feature) => {
      const geometry = feature.geometry;
      if (!geometry || geometry.type !== "LineString" || !Array.isArray(geometry.coordinates)) {
        return feature;
      }
      return {
        ...feature,
        geometry: {
          ...geometry,
          coordinates: smoothLineCoordinates(geometry.coordinates),
        },
      };
    }),
  };
}

/** Límites geográficos aceptados por la API / RPC. */
export interface HeatmapBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export const WORLD_BOUNDS: HeatmapBounds = {
  minLat: -85,
  maxLat: 85,
  minLon: -180,
  maxLon: 180,
};
