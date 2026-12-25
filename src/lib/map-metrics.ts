import type { GradeKey } from "@/lib/analytics/types";
import { GRADE_COLORS } from "@/lib/analytics/zones";
import { formatClock } from "@/lib/format";

/* --------------------------------------------------------------------------
 * Configuración compartida del mapa coloreado por métrica y su leyenda.
 * -------------------------------------------------------------------------- */

export type MapMetric = "grade" | "pace" | "gap" | "hr" | "cadence" | "elevation" | "power";

export interface MapMetricOption {
  id: MapMetric;
  label: string;
  shortLabel: string;
}

export const MAP_METRIC_OPTIONS: readonly MapMetricOption[] = [
  { id: "grade", label: "Pendiente %", shortLabel: "Pendiente" },
  { id: "pace", label: "Ritmo", shortLabel: "Ritmo" },
  { id: "gap", label: "GAP", shortLabel: "GAP" },
  { id: "hr", label: "Frecuencia cardíaca", shortLabel: "FC" },
  { id: "cadence", label: "Cadencia", shortLabel: "Cadencia" },
  { id: "elevation", label: "Elevación", shortLabel: "Elevación" },
  { id: "power", label: "Potencia", shortLabel: "Potencia" },
];

export const GRADE_BUCKET_ORDER: readonly GradeKey[] = [
  "strong_down",
  "down",
  "flat",
  "mod_up",
  "steep_up",
  "wall",
];

export const GRADE_BUCKET_COLORS: readonly string[] = GRADE_BUCKET_ORDER.map(
  (key) => GRADE_COLORS[key],
);

export interface GradeLegendItem {
  key: GradeKey;
  label: string;
  range: string;
  color: string;
}

export const GRADE_LEGEND_ITEMS: readonly GradeLegendItem[] = [
  { key: "strong_down", label: "Bajada fuerte", range: "< -6 %", color: GRADE_COLORS.strong_down },
  { key: "down", label: "Bajada suave", range: "-6 a -2 %", color: GRADE_COLORS.down },
  { key: "flat", label: "Llano", range: "-2 a +2 %", color: GRADE_COLORS.flat },
  { key: "mod_up", label: "Subida moderada", range: "+2 a +6 %", color: GRADE_COLORS.mod_up },
  { key: "steep_up", label: "Subida fuerte", range: "+6 a +10 %", color: GRADE_COLORS.steep_up },
  { key: "wall", label: "Muro", range: "> +10 %", color: GRADE_COLORS.wall },
];

export interface ContinuousMetricDefinition {
  title: string;
  /** Colores de menor a mayor valor de la variable representada. */
  palette: readonly string[];
  lowWord: string;
  highWord: string;
  /** Etiqueta para un valor del dominio (p. ej. velocidad → ritmo). */
  labelFor: (value: number) => string;
  /** Formato corto para tooltips. */
  valueFor: (value: number) => string;
}

const PACE_PALETTE = ["#38bdf8", "#34d399", "#facc15", "#fb923c", "#f43f5e"] as const;
const ELEVATION_PALETTE = ["#34d399", "#a3e635", "#facc15", "#f59e0b", "#f8fafc"] as const;

export const CONTINUOUS_METRIC_DEFS: Record<
  Exclude<MapMetric, "grade">,
  ContinuousMetricDefinition
> = {
  pace: {
    title: "Ritmo",
    palette: PACE_PALETTE,
    lowWord: "lento",
    highWord: "rápido",
    labelFor: (speedMs) => (speedMs > 0 ? formatClock(1000 / speedMs) : "—"),
    valueFor: (speedMs) => (speedMs > 0 ? `${formatClock(1000 / speedMs)} /km` : "—"),
  },
  gap: {
    title: "GAP · ritmo equivalente",
    palette: PACE_PALETTE,
    lowWord: "lento",
    highWord: "rápido",
    labelFor: (speedMs) => (speedMs > 0 ? formatClock(1000 / speedMs) : "—"),
    valueFor: (speedMs) => (speedMs > 0 ? `${formatClock(1000 / speedMs)} /km` : "—"),
  },
  hr: {
    title: "Frecuencia cardíaca",
    palette: ["#38bdf8", "#34d399", "#facc15", "#fb923c", "#ef4444"],
    lowWord: "bajo",
    highWord: "alto",
    labelFor: (value) => `${Math.round(value)} ppm`,
    valueFor: (value) => `${Math.round(value)} ppm`,
  },
  cadence: {
    title: "Cadencia",
    palette: ["#22d3ee", "#818cf8", "#c084fc", "#f472b6"],
    lowWord: "baja",
    highWord: "alta",
    labelFor: (value) => `${Math.round(value)} spm`,
    valueFor: (value) => `${Math.round(value)} spm`,
  },
  elevation: {
    title: "Elevación",
    palette: ELEVATION_PALETTE,
    lowWord: "baja",
    highWord: "alta",
    labelFor: (value) => `${Math.round(value)} m`,
    valueFor: (value) => `${Math.round(value)} m`,
  },
  power: {
    title: "Potencia",
    palette: ["#818cf8", "#c084fc", "#f472b6", "#fb923c", "#facc15"],
    lowWord: "baja",
    highWord: "alta",
    labelFor: (value) => `${Math.round(value)} W`,
    valueFor: (value) => `${Math.round(value)} W`,
  },
};

/** Valor numérico que colorea cada punto para una métrica continua. */
export function continuousMetricValue(
  metric: Exclude<MapMetric, "grade">,
  point: {
    vel: number;
    gapPace: number | null;
    hr: number | null;
    cad: number | null;
    elevation: number | null;
    pwr: number | null;
  },
): number | null {
  switch (metric) {
    case "pace":
      return point.vel > 0 ? point.vel : null;
    case "gap":
      return point.gapPace !== null && point.gapPace > 0 ? 1000 / point.gapPace : null;
    case "hr":
      return point.hr;
    case "cadence":
      return point.cad;
    case "elevation":
      return point.elevation;
    case "power":
      return point.pwr;
    default:
      return null;
  }
}

/** Etiqueta legible para un bucket de pendiente. */
export function gradeRangeLabel(key: GradeKey): string {
  return GRADE_LEGEND_ITEMS.find((item) => item.key === key)?.range ?? "";
}
