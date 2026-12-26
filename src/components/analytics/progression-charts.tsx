"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { Chart } from "@/components/charts/chart";
import { useChartTokens } from "@/components/theme/theme-provider";
import { formatClock, formatNumber } from "@/lib/format";
import { CHART_FONT_FAMILY, CHART_MONO_FONT_FAMILY, hexToRgba } from "@/lib/theme";

export interface BestEffortAttempt {
  date: string;
  durationS: number;
  activityName: string;
  activityId: string;
}

export interface EfficiencyPoint {
  date: string;
  ef: number;
  paceSPerKm: number;
  hr: number;
  activityName: string;
  activityId: string;
}

const MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

function cumulativeBestLine(attempts: BestEffortAttempt[]): number[] {
  let runningBest = Number.POSITIVE_INFINITY;
  return attempts.map((attempt) => {
    runningBest = Math.min(runningBest, attempt.durationS);
    return Math.round(runningBest * 10) / 10;
  });
}

function rollingAverage(points: EfficiencyPoint[], windowSize: number): number[] {
  return points.map((_, index) => {
    const from = Math.max(0, index - windowSize + 1);
    let sum = 0;
    for (let i = from; i <= index; i += 1) sum += points[i].ef;
    return Math.round((sum / (index - from + 1)) * 1000) / 1000;
  });
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${String(date.getUTCFullYear()).slice(-2)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------------- */
/* Progresión de best efforts                                                 */
/* -------------------------------------------------------------------------- */

export function BestEffortProgressionChart({ attempts }: { attempts: BestEffortAttempt[] }) {
  const tokens = useChartTokens();

  const option = React.useMemo(() => {
    const labels = attempts.map((attempt) => shortDate(attempt.date));
    const scatter = attempts.map((attempt) => Math.round(attempt.durationS * 10) / 10);
    const bestLine = cumulativeBestLine(attempts);
    const axisLabel = {
      color: tokens.text,
      fontSize: 10,
      fontFamily: CHART_MONO_FONT_FAMILY,
    };
    const pointerColor = tokens.mode === "dark" ? "rgba(255,255,255,0.2)" : "rgba(16,24,40,0.2)";

    const option = {
      animation: false,
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      grid: { left: 52, right: 18, top: 18, bottom: 32 },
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
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const attempt = index >= 0 && index < attempts.length ? attempts[index] : null;
          if (!attempt) return "";
          const best = bestLine[index];
          return `
            <div class="op-tooltip" style="min-width:190px;max-width:280px">
              <p style="margin:0 0 6px;font-family:${CHART_MONO_FONT_FAMILY};font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:${tokens.muted}">${shortDate(attempt.date)}</p>
              <p style="margin:0 0 6px;font-size:11px;color:${tokens.textStrong};white-space:normal">${escapeHtml(attempt.activityName)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:${tokens.info}">Intento</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.info}">${formatClock(attempt.durationS)}</span>
                <span style="color:${tokens.accent}">Mejor hasta la fecha</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.accent}">${formatClock(best)}</span>
              </div>
            </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: tokens.axis } },
        axisLabel: { ...axisLabel, margin: 10, hideOverlap: true, interval: "auto" },
      },
      yAxis: {
        type: "value",
        inverse: true,
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabel, formatter: (value: number) => formatClock(value) },
        splitLine: { lineStyle: { color: tokens.grid } },
        splitNumber: 4,
      },
      series: [
        {
          name: "Mejor acumulado",
          type: "line",
          step: "end",
          data: bestLine,
          showSymbol: false,
          z: 3,
          lineStyle: { color: tokens.accent, width: 1.6 },
          itemStyle: { color: tokens.accent },
          areaStyle: { color: hexToRgba(tokens.accent, tokens.mode === "dark" ? 0.08 : 0.05) },
          emphasis: { disabled: true },
        },
        {
          name: "Intento",
          type: "scatter",
          data: scatter,
          symbolSize: 6,
          z: 4,
          itemStyle: {
            color: tokens.info,
            borderColor: tokens.symbolBorder,
            borderWidth: 1,
            opacity: 0.9,
          },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [attempts, tokens]);

  return <Chart option={option} className="h-full w-full" />;
}

/* -------------------------------------------------------------------------- */
/* Eficiencia velocidad-FC (EF)                                               */
/* -------------------------------------------------------------------------- */

export function EfficiencyChart({ points }: { points: EfficiencyPoint[] }) {
  const tokens = useChartTokens();

  const option = React.useMemo(() => {
    const labels = points.map((point) => shortDate(point.date));
    const scatter = points.map((point) => Math.round(point.ef * 1000) / 1000);
    const trend = rollingAverage(points, 6);
    const axisLabel = {
      color: tokens.text,
      fontSize: 10,
      fontFamily: CHART_MONO_FONT_FAMILY,
    };
    const pointerColor = tokens.mode === "dark" ? "rgba(255,255,255,0.2)" : "rgba(16,24,40,0.2)";

    const option = {
      animation: false,
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      grid: { left: 52, right: 18, top: 18, bottom: 34 },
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
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const point = index >= 0 && index < points.length ? points[index] : null;
          if (!point) return "";
          return `
            <div class="op-tooltip" style="min-width:196px;max-width:290px">
              <p style="margin:0 0 6px;font-family:${CHART_MONO_FONT_FAMILY};font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:${tokens.muted}">${shortDate(point.date)}</p>
              <p style="margin:0 0 6px;font-size:11px;color:${tokens.textStrong};white-space:normal">${escapeHtml(point.activityName)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:${tokens.accent}">EF (GAP/FC)</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.accent}">${formatNumber(point.ef, 2)} m/min·bpm</span>
                <span style="color:${tokens.muted}">Ritmo medio</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatClock(point.paceSPerKm)} /km</span>
                <span style="color:${tokens.muted}">FC media</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.negative}">${Math.round(point.hr)} ppm</span>
              </div>
            </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: tokens.axis } },
        axisLabel: { ...axisLabel, margin: 10, hideOverlap: true, interval: "auto" },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabel, formatter: (value: number) => formatNumber(value, 2) },
        splitLine: { lineStyle: { color: tokens.grid } },
        splitNumber: 4,
      },
      series: [
        {
          name: "Tendencia (6 sesiones)",
          type: "line",
          data: trend,
          smooth: 0.25,
          showSymbol: false,
          z: 3,
          lineStyle: { color: tokens.accent, width: 1.8 },
          itemStyle: { color: tokens.accent },
          emphasis: { disabled: true },
        },
        {
          name: "EF",
          type: "scatter",
          data: scatter,
          symbolSize: 6,
          z: 4,
          itemStyle: {
            color: tokens.accent,
            borderColor: tokens.symbolBorder,
            borderWidth: 1,
            opacity: 0.72,
          },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [points, tokens]);

  return <Chart option={option} className="h-full w-full" />;
}
