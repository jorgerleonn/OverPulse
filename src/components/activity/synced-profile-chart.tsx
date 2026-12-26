"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { Chart, type EChartInstance } from "@/components/charts/chart";
import { useChartTokens } from "@/components/theme/theme-provider";
import { lowerBound } from "@/lib/analytics/math";
import type { StreamColumns } from "@/lib/analytics/types";
import {
  formatClock,
  formatDistance,
  formatElevation,
  formatPace,
  formatPercentSigned,
} from "@/lib/format";
import {
  CHART_FONT_FAMILY,
  CHART_MONO_FONT_FAMILY,
  hexToRgba,
  type ChartTokens,
} from "@/lib/theme";

export interface ChartHoverState {
  index: number | null;
  origin: "chart" | "map" | null;
}

interface SyncedProfileChartProps {
  columns: StreamColumns;
  hover: ChartHoverState;
  onHoverChange: (index: number | null) => void;
}

interface ProfileData {
  t: number[];
  dist: number[];
  altSmooth: (number | null)[];
  alt: (number | null)[];
  grade: number[];
  vel: number[];
  gapPace: (number | null)[];
  hr: (number | null)[];
  cad: (number | null)[];
  pwr: (number | null)[];
  xsKm: number[];
  series: {
    alt: Array<[number, number | null]>;
    pace: Array<[number, number | null]>;
    gap: Array<[number, number | null]>;
    hr: Array<[number, number | null]>;
    cad: Array<[number, number | null]>;
  };
  hasData: boolean;
  maxKm: number;
}

function buildProfileData(columns: StreamColumns): ProfileData {
  const n = columns.t?.length ?? 0;
  const t = columns.t ?? [];
  const dist = columns.dist ?? [];
  const altSmooth = columns.alt_smooth ?? [];
  const alt = columns.alt ?? [];
  const grade = columns.grade ?? [];
  const vel = columns.vel ?? [];
  const gapPace = columns.gap_pace ?? [];
  const hr = columns.hr ?? [];
  const cad = columns.cad ?? [];
  const pwr = columns.pwr ?? [];

  const xsKm: number[] = new Array(n);
  const altSeries: Array<[number, number | null]> = new Array(n);
  const paceSeries: Array<[number, number | null]> = new Array(n);
  const gapSeries: Array<[number, number | null]> = new Array(n);
  const hrSeries: Array<[number, number | null]> = new Array(n);
  const cadSeries: Array<[number, number | null]> = new Array(n);

  for (let i = 0; i < n; i += 1) {
    const km = Math.round(((dist[i] ?? 0) / 1000) * 10000) / 10000;
    xsKm[i] = km;
    const altitude = altSmooth[i] ?? alt[i] ?? null;
    altSeries[i] = [km, altitude];
    const speed = vel[i] ?? 0;
    paceSeries[i] = [km, speed > 0.05 && speed <= 12 ? 1000 / speed : null];
    const gap = gapPace[i];
    gapSeries[i] = [km, gap !== null && gap !== undefined && gap > 0 ? gap : null];
    hrSeries[i] = [km, hr[i] ?? null];
    cadSeries[i] = [km, cad[i] ?? null];
  }

  const maxKm = Math.max(xsKm[n - 1] ?? 0.1, 0.1);

  return {
    t,
    dist,
    altSmooth,
    alt,
    grade,
    vel,
    gapPace,
    hr,
    cad,
    pwr,
    xsKm,
    series: { alt: altSeries, pace: paceSeries, gap: gapSeries, hr: hrSeries, cad: cadSeries },
    hasData: n >= 2 && maxKm > 0,
    maxKm,
  };
}

function tooltipHtml(data: ProfileData, index: number, tokens: ChartTokens): string {
  if (index < 0 || index >= data.t.length) return "";
  const altitude = data.altSmooth[index] ?? data.alt[index] ?? null;
  const speed = data.vel[index] ?? 0;
  const pace = speed > 0.05 && speed <= 12 ? 1000 / speed : null;
  const gap = data.gapPace[index] ?? null;
  const hr = data.hr[index] ?? null;
  const cad = data.cad[index] ?? null;
  const pwr = data.pwr[index] ?? null;
  const grade = data.grade[index] ?? 0;

  const rows: Array<[string, string, string]> = [
    ["Tiempo", formatClock(data.t[index]), tokens.textStrong],
    ["Altitud", formatElevation(altitude), tokens.warning],
    ["Pendiente", formatPercentSigned(grade * 100, 1), tokens.warning],
    ["Ritmo", formatPace(pace, "km", true), tokens.accent],
    ["GAP", formatPace(gap, "km", true), tokens.info],
    ["FC", hr !== null ? `${Math.round(hr)} ppm` : "—", tokens.negative],
    ["Cadencia", cad !== null ? `${Math.round(cad)} spm` : "—", tokens.violet],
    ["Potencia", pwr !== null ? `${Math.round(pwr)} W` : "—", tokens.warning],
  ];

  const divider = tokens.mode === "dark" ? "rgba(255,255,255,0.08)" : "#e7ebf0";

  return `
    <div class="op-tooltip" style="min-width:196px">
      <div style="display:flex;justify-content:space-between;gap:16px;padding-bottom:6px;margin-bottom:6px;border-bottom:1px solid ${divider}">
        <span style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:${tokens.muted}">Distancia</span>
        <span style="font-family:${CHART_MONO_FONT_FAMILY};font-size:11px;color:${tokens.textStrong}">${formatDistance(data.dist[index], "km")}</span>
      </div>
      <div style="display:grid;grid-template-columns:auto auto;gap:3px 14px;font-size:11px">
        ${rows
          .map(
            ([label, value, color]) =>
              `<span style="color:${tokens.muted}">${label}</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${color}">${value}</span>`,
          )
          .join("")}
      </div>
    </div>`;
}

function buildOption(data: ProfileData, tokens: ChartTokens): EChartsOption {
  const titleStyle = {
    color: tokens.muted,
    fontSize: 10,
    fontWeight: 600,
    fontFamily: CHART_MONO_FONT_FAMILY,
  } as const;
  const axisLabelStyle = {
    color: tokens.text,
    fontSize: 10,
    fontFamily: CHART_MONO_FONT_FAMILY,
  } as const;
  const pointerColor = tokens.mode === "dark" ? "rgba(255,255,255,0.26)" : "rgba(16,24,40,0.24)";

  const xAxes = [0, 1, 2, 3].map((gridIndex) => ({
    type: "value" as const,
    gridIndex,
    min: 0,
    max: data.maxKm,
    boundaryGap: false,
    axisLine: {
      show: gridIndex === 3,
      lineStyle: { color: tokens.axis },
    },
    axisTick: { show: false },
    axisLabel:
      gridIndex === 3
        ? {
            ...axisLabelStyle,
            margin: 10,
            formatter: (value: number) => `${Number(value).toFixed(1)} km`,
          }
        : { show: false },
    splitLine: { show: false },
    axisPointer: {
      show: true,
      snap: true,
      lineStyle: { color: pointerColor, width: 1, type: "solid" as const },
      label: { show: false },
    },
  }));

  const yBase = {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { ...axisLabelStyle, margin: 8 },
    splitLine: { lineStyle: { color: tokens.grid } },
    splitNumber: 2,
    scale: true,
  };

  const option = {
    animation: false,
    textStyle: { fontFamily: CHART_FONT_FAMILY },
    title: [
      { text: "ELEVACIÓN · m", left: 12, top: 8, textStyle: titleStyle },
      { text: "RITMO Y GAP · /km", left: 12, top: 118, textStyle: titleStyle },
      { text: "FRECUENCIA CARDÍACA · ppm", left: 12, top: 222, textStyle: titleStyle },
      { text: "CADENCIA · spm", left: 12, top: 314, textStyle: titleStyle },
    ],
    grid: [
      { left: 54, right: 16, top: 32, height: 78 },
      { left: 54, right: 16, top: 142, height: 72 },
      { left: 54, right: 16, top: 246, height: 60 },
      { left: 54, right: 16, top: 338, height: 56 },
    ],
    axisPointer: {
      link: [{ xAxisIndex: "all" }],
      lineStyle: { color: pointerColor, width: 1, type: "solid" },
    },
    tooltip: {
      trigger: "axis",
      confine: true,
      transitionDuration: 0,
      backgroundColor: "transparent",
      borderWidth: 0,
      padding: 0,
      extraCssText: "box-shadow:none;",
      axisPointer: {
        type: "line",
        snap: true,
        lineStyle: { color: pointerColor, width: 1, type: "solid" },
        label: { show: false },
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params];
        const first = list[0] as { dataIndex?: number; axisValue?: number | string } | undefined;
        let index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
        if (index < 0 && first?.axisValue !== undefined) {
          const targetM = Number(first.axisValue) * 1000;
          if (Number.isFinite(targetM)) {
            const hi = lowerBound(data.dist, targetM);
            index = Math.max(
              0,
              Math.min(data.t.length - 1, hi >= data.t.length ? data.t.length - 1 : hi),
            );
          }
        }
        return tooltipHtml(data, index, tokens);
      },
    },
    xAxis: xAxes,
    yAxis: [
      {
        ...yBase,
        gridIndex: 0,
        axisLabel: { ...yBase.axisLabel, formatter: (value: number) => `${Math.round(value)}` },
      },
      {
        ...yBase,
        gridIndex: 1,
        inverse: true,
        axisLabel: {
          ...yBase.axisLabel,
          formatter: (value: number) => formatClock(value),
        },
      },
      {
        ...yBase,
        gridIndex: 2,
        axisLabel: { ...yBase.axisLabel, formatter: (value: number) => `${Math.round(value)}` },
      },
      {
        ...yBase,
        gridIndex: 3,
        axisLabel: { ...yBase.axisLabel, formatter: (value: number) => `${Math.round(value)}` },
      },
    ],
    series: [
      {
        name: "Elevación",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: data.series.alt,
        showSymbol: false,
        connectNulls: true,
        smooth: 0.12,
        lineStyle: { color: tokens.warning, width: 1.5 },
        itemStyle: { color: tokens.warning },
        areaStyle: { color: hexToRgba(tokens.warning, tokens.mode === "dark" ? 0.08 : 0.07) },
        emphasis: { disabled: true },
      },
      {
        name: "Ritmo",
        type: "line",
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: data.series.pace,
        showSymbol: false,
        connectNulls: false,
        smooth: 0.15,
        lineStyle: { color: tokens.accent, width: 1.6 },
        itemStyle: { color: tokens.accent },
        emphasis: { disabled: true },
      },
      {
        name: "GAP",
        type: "line",
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: data.series.gap,
        showSymbol: false,
        connectNulls: false,
        smooth: 0.15,
        lineStyle: { color: tokens.info, width: 1.4, type: "dashed" },
        itemStyle: { color: tokens.info },
        emphasis: { disabled: true },
      },
      {
        name: "FC",
        type: "line",
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: data.series.hr,
        showSymbol: false,
        connectNulls: true,
        smooth: 0.18,
        lineStyle: { color: tokens.negative, width: 1.5 },
        itemStyle: { color: tokens.negative },
        areaStyle: { color: hexToRgba(tokens.negative, tokens.mode === "dark" ? 0.06 : 0.05) },
        emphasis: { disabled: true },
      },
      {
        name: "Cadencia",
        type: "line",
        xAxisIndex: 3,
        yAxisIndex: 3,
        data: data.series.cad,
        showSymbol: false,
        connectNulls: true,
        smooth: 0.2,
        lineStyle: { color: tokens.violet, width: 1.4 },
        itemStyle: { color: tokens.violet },
        emphasis: { disabled: true },
      },
    ],
  };

  return option as unknown as EChartsOption;
}

/**
 * Perfil sincronizado con el mapa:
 * - hover en la gráfica → `onHoverChange(index)` (el mapa mueve el marcador)
 * - hover en el mapa (`origin: "map"`) → `showTip` en el índice indicado
 */
export function SyncedProfileChart({ columns, hover, onHoverChange }: SyncedProfileChartProps) {
  const chartRef = React.useRef<EChartInstance | null>(null);
  const [ready, setReady] = React.useState(false);
  const data = React.useMemo(() => buildProfileData(columns), [columns]);
  const tokens = useChartTokens();
  const option = React.useMemo(() => buildOption(data, tokens), [data, tokens]);

  const handleReady = React.useCallback((chart: EChartInstance) => {
    chartRef.current = chart;
    setReady(true);
  }, []);

  React.useEffect(() => {
    return () => {
      chartRef.current = null;
    };
  }, []);

  const handleAxisPointer = React.useCallback(
    (params: unknown) => {
      if (!data.hasData) return;
      const axesInfo = (params as { axesInfo?: Array<{ value?: number | string }> })?.axesInfo;
      const raw = axesInfo?.find((axis) => axis.value !== undefined)?.value;
      if (raw === undefined) return;
      const km = Number(raw);
      if (!Number.isFinite(km)) return;
      const targetM = km * 1000;
      const n = data.dist.length;
      const hi = lowerBound(data.dist, targetM);
      let index: number;
      if (hi <= 0) index = 0;
      else if (hi >= n) index = n - 1;
      else {
        index = targetM - data.dist[hi - 1] <= data.dist[hi] - targetM ? hi - 1 : hi;
      }
      onHoverChange(index);
    },
    [data, onHoverChange],
  );

  const handleGlobalOut = React.useCallback(() => {
    onHoverChange(null);
  }, [onHoverChange]);

  const events = React.useMemo(
    () => ({ updateAxisPointer: handleAxisPointer, globalout: handleGlobalOut }),
    [handleAxisPointer, handleGlobalOut],
  );

  /* Sincronización mapa → gráfica */
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !ready || !data.hasData) return;
    if (hover.origin !== "map") return;

    if (hover.index === null) {
      chart.dispatchAction({ type: "hideTip" });
      return;
    }
    const count = data.dist.length;
    if (count === 0) return;
    const dataIndex = Math.max(0, Math.min(count - 1, hover.index));
    chart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex });
  }, [hover, ready, data]);

  if (!data.hasData) {
    return (
      <div className="flex h-[300px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-surface-subtle px-6 text-center">
        <p className="text-[13px] font-medium text-foreground/80">Sin perfil de telemetría</p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          Esta actividad no tiene streams suficientes para dibujar elevación, ritmo, FC y cadencia.
        </p>
      </div>
    );
  }

  return (
    <div
      className="h-[440px] w-full"
      role="img"
      aria-label="Perfil de la actividad: elevación, ritmo, GAP, frecuencia cardíaca y cadencia"
    >
      <Chart option={option} events={events} onReady={handleReady} />
    </div>
  );
}
