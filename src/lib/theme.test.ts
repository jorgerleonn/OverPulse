import { describe, expect, it } from "vitest";
import {
  ACCENT_OPTIONS,
  getAccentHex,
  getChartTokens,
  hexToRgba,
  normalizeAccent,
  normalizeTheme,
} from "@/lib/theme";
import { buildAccentHeatmapPalette, getHeatmapPalette } from "@/lib/heatmap";

describe("theme helpers", () => {
  it("normaliza tema y acento con valores por defecto seguros", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme(null)).toBe("dark");
    expect(normalizeTheme("otro")).toBe("dark");
    expect(normalizeAccent("emerald")).toBe("emerald");
    expect(normalizeAccent("indigo")).toBe("indigo");
    expect(normalizeAccent("nope")).toBe("blue");
    expect(normalizeAccent(undefined)).toBe("blue");
  });

  it("expone los cuatro acentos con contraste y color por tema", () => {
    expect(ACCENT_OPTIONS.map((option) => option.id)).toEqual([
      "blue",
      "emerald",
      "terracotta",
      "indigo",
    ]);
    expect(getAccentHex("blue", "dark")).toBe("#5b9cff");
    expect(getAccentHex("blue", "light")).toBe("#2563eb");
    expect(getAccentHex("emerald", "dark")).toBe("#37b78c");
    expect(getAccentHex("terracotta", "light")).toBe("#b5461f");
    for (const option of ACCENT_OPTIONS) {
      expect(option.dark).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.light).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("resuelve tokens de gráfica según tema y acento", () => {
    const dark = getChartTokens("dark", "emerald");
    const light = getChartTokens("light", "emerald");
    expect(dark.accent).toBe("#37b78c");
    expect(light.accent).toBe("#047857");
    expect(dark.mode).toBe("dark");
    expect(light.mode).toBe("light");
    expect(dark.grid).not.toBe(light.grid);
    expect(dark.tooltipBg).not.toBe(light.tooltipBg);
  });

  it("convierte hex a rgba y tolera valores inválidos", () => {
    expect(hexToRgba("#2563eb", 0.5)).toBe("rgba(37, 99, 235, 0.5)");
    expect(hexToRgba("#fff", 1)).toBe("rgba(255, 255, 255, 1)");
    expect(hexToRgba("no-hex", 0.4)).toMatch(/^rgba\(/);
  });
});

describe("paleta de heatmap basada en acento", () => {
  it("la primera paleta usa el color de acento y conserva paradas 0→1", () => {
    const palette = getHeatmapPalette("orange", "#37b78c", "dark");
    expect(palette.label).toBe("Acento");
    expect(palette.lineColor).toBe("#37b78c");
    expect(palette.swatch).toBe("#37b78c");
    expect(palette.heatRamp).toHaveLength(6);
    expect(palette.heatRamp[0]).toBe("rgba(55, 183, 140, 0)");
    expect(palette.heatRamp[5]).toBe("rgba(255,255,255,1)");
    expect(palette.gradientCss).toContain("#37b78c");
  });

  it("en tema claro aclara el halo y las paletas extra no cambian", () => {
    const dark = getHeatmapPalette("orange", "#2563eb", "dark");
    const light = getHeatmapPalette("orange", "#2563eb", "light");
    expect(light.glowColor).not.toBe(dark.glowColor);
    expect(getHeatmapPalette("cyan", "#2563eb", "light").label).toBe("Cian neón");
    expect(getHeatmapPalette("plasma", "#2563eb", "dark").id).toBe("plasma");
    expect(buildAccentHeatmapPalette("#b5461f").heatRamp).toHaveLength(6);
  });
});
