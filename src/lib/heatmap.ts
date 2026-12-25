import type { FeatureCollection, LineString } from "geojson";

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
