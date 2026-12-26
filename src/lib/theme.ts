export type ThemeMode = "light" | "dark";
export type AccentId = "blue" | "emerald" | "terracotta" | "indigo";

export interface AccentOption {
  id: AccentId;
  label: string;
  dark: string;
  darkHover: string;
  darkContrast: string;
  light: string;
  lightHover: string;
  lightContrast: string;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  {
    id: "blue",
    label: "Azul técnico",
    dark: "#5b9cff",
    darkHover: "#79adff",
    darkContrast: "#07111f",
    light: "#2563eb",
    lightHover: "#1d4ed8",
    lightContrast: "#ffffff",
  },
  {
    id: "emerald",
    label: "Esmeralda",
    dark: "#37b78c",
    darkHover: "#4fc9a2",
    darkContrast: "#04170f",
    light: "#047857",
    lightHover: "#036847",
    lightContrast: "#ffffff",
  },
  {
    id: "terracotta",
    label: "Terracota",
    dark: "#e0794f",
    darkHover: "#ec916b",
    darkContrast: "#1d0c06",
    light: "#b5461f",
    lightHover: "#9c3a18",
    lightContrast: "#ffffff",
  },
  {
    id: "indigo",
    label: "Índigo",
    dark: "#8b95ff",
    darkHover: "#a5adff",
    darkContrast: "#080a20",
    light: "#4338ca",
    lightHover: "#3730a3",
    lightContrast: "#ffffff",
  },
] as const;

export const THEME_COOKIE = "op_theme";
export const ACCENT_COOKIE = "op_accent";
export const DEFAULT_THEME: ThemeMode = "dark";
export const DEFAULT_ACCENT: AccentId = "blue";

export function normalizeTheme(value: string | null | undefined): ThemeMode {
  return value === "light" ? "light" : "dark";
}

export function normalizeAccent(value: string | null | undefined): AccentId {
  return ACCENT_OPTIONS.some((option) => option.id === value)
    ? (value as AccentId)
    : DEFAULT_ACCENT;
}

export function getAccentOption(accent: AccentId): AccentOption {
  return ACCENT_OPTIONS.find((option) => option.id === accent) ?? ACCENT_OPTIONS[0];
}

export function getAccentHex(accent: AccentId, theme: ThemeMode): string {
  const option = getAccentOption(accent);
  return theme === "dark" ? option.dark : option.light;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return `rgba(91, 156, 255, ${alpha})`;
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface ChartTokens {
  mode: ThemeMode;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  text: string;
  textStrong: string;
  muted: string;
  grid: string;
  axis: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  positive: string;
  negative: string;
  warning: string;
  info: string;
  violet: string;
  symbolBorder: string;
}

/** Colores resueltos para ECharts (canvas no entiende `color-mix`). */
export function getChartTokens(theme: ThemeMode, accent: AccentId): ChartTokens {
  const accentHex = getAccentHex(accent, theme);
  if (theme === "light") {
    return {
      mode: theme,
      accent: accentHex,
      accentSoft: hexToRgba(accentHex, 0.1),
      accentBorder: hexToRgba(accentHex, 0.32),
      text: "#667085",
      textStrong: "#141a22",
      muted: "#667085",
      grid: "#e7ebf0",
      axis: "#cfd6df",
      tooltipBg: "#ffffff",
      tooltipBorder: "#dfe4ea",
      tooltipText: "#141a22",
      positive: "#087a5b",
      negative: "#b42318",
      warning: "#a16207",
      info: "#0e6f96",
      violet: "#6d28d9",
      symbolBorder: "#ffffff",
    };
  }
  return {
    mode: theme,
    accent: accentHex,
    accentSoft: hexToRgba(accentHex, 0.14),
    accentBorder: hexToRgba(accentHex, 0.38),
    text: "#8d99aa",
    textStrong: "#e9eef5",
    muted: "#7b8a9e",
    grid: "rgba(255, 255, 255, 0.06)",
    axis: "rgba(255, 255, 255, 0.14)",
    tooltipBg: "rgba(17, 24, 33, 0.97)",
    tooltipBorder: "#2a3442",
    tooltipText: "#e9eef5",
    positive: "#3fbf8f",
    negative: "#e06c6c",
    warning: "#d9a441",
    info: "#5aa7d6",
    violet: "#a78bfa",
    symbolBorder: "#151a21",
  };
}

export const CHART_FONT_FAMILY =
  "Inter, 'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
export const CHART_MONO_FONT_FAMILY =
  "'JetBrains Mono', 'Cascadia Code', Consolas, ui-monospace, monospace";
