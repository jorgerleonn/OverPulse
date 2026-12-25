"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { Chart } from "@/components/charts/chart";
import { formatClock, formatNumber } from "@/lib/format";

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

const AXIS_LABEL = {
  color: "#64748b",
  fontSize: 9,
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
} as const;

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

/* -------------------------------------------------------------------------- */
/* Progresión de best efforts                                                 */
/* -------------------------------------------------------------------------- */

export function BestEffortProgressionChart({ attempts }: { attempts: BestEffortAttempt[] }) {
  const option = React.useMemo(() => {
    const labels = attempts.map((attempt) => shortDate(attempt.date));
    const scatter = attempts.map((attempt) => Math.round(attempt.durationS * 10) / 10);

    const bestLine = cumulativeBestLine(attempts);

    const option = {
      animation: false,
      textStyle: { fontFamily: "Inter, Segoe UI, system-ui, sans-serif" },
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
          lineStyle: { color: "rgba(255,255,255,0.22)", width: 1, type: "solid" },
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
              <p style="margin:0 0 6px;font-family:ui-monospace,monospace;font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#7b8a9e">${shortDate(attempt.date)}</p>
              <p style="margin:0 0 6px;font-size:11px;color:#e2e8f0;white-space:normal">${escapeHtml(attempt.activityName)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:#38bdf8">Intento</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#7dd3fc">${formatClock(attempt.durationS)}</span>
                <span style="color:#fb923c">Mejor hasta la fecha</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#fdba74">${formatClock(best)}</span>
              </div>
            </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "rgba(148,163,184,0.18)" } },
        axisLabel: { ...AXIS_LABEL, margin: 10, hideOverlap: true, interval: "auto" },
      },
      yAxis: {
        type: "value",
        inverse: true,
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...AXIS_LABEL, formatter: (value: number) => formatClock(value) },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.055)" } },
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
          lineStyle: { color: "#fb923c", width: 2 },
          itemStyle: { color: "#fb923c" },
          areaStyle: { color: "rgba(251,146,60,0.06)" },
          emphasis: { disabled: true },
        },
        {
          name: "Intento",
          type: "scatter",
          data: scatter,
          symbolSize: 7,
          z: 4,
          itemStyle: {
            color: "#38bdf8",
            borderColor: "#071018",
            borderWidth: 1.2,
            opacity: 0.9,
          },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [attempts]);

  return <Chart option={option} className="h-full w-full" />;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------------- */
/* Eficiencia velocidad-FC (EF)                                               */
/* -------------------------------------------------------------------------- */

export function EfficiencyChart({ points }: { points: EfficiencyPoint[] }) {
  const option = React.useMemo(() => {
    const labels = points.map((point) => shortDate(point.date));
    const scatter = points.map((point) => Math.round(point.ef * 1000) / 1000);

    const trend = rollingAverage(points, 6);

    const option = {
      animation: false,
      textStyle: { fontFamily: "Inter, Segoe UI, system-ui, sans-serif" },
      grid: { left: 48, right: 18, top: 18, bottom: 34 },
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
          lineStyle: { color: "rgba(255,255,255,0.22)", width: 1, type: "solid" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const point = index >= 0 && index < points.length ? points[index] : null;
          if (!point) return "";
          return `
            <div class="op-tooltip" style="min-width:190px;max-width:280px">
              <p style="margin:0 0 6px;font-family:ui-monospace,monospace;font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#7b8a9e">${shortDate(point.date)}</p>
              <p style="margin:0 0 6px;font-size:11px;color:#e2e8f0;white-space:normal">${escapeHtml(point.activityName)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:#22d3ee">EF (GAP/FC)</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#67e8f9">${formatNumber(point.ef, 2)} m/min·bpm</span>
                <span style="color:#7b8a9e">Ritmo medio</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${formatClock(point.paceSPerKm)} /km</span>
                <span style="color:#7b8a9e">FC media</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#fca5a5">${Math.round(point.hr)} ppm</span>
              </div>
            </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "rgba(148,163,184,0.18)" } },
        axisLabel: { ...AXIS_LABEL, margin: 10, hideOverlap: true, interval: "auto" },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          ...AXIS_LABEL,
          formatter: (value: number) => formatNumber(value, 2),
        },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.055)" } },
        splitNumber: 4,
      },
      series: [
        {
          name: "Tendencia (6 sesiones)",
          type: "line",
          data: trend,
          smooth: 0.3,
          showSymbol: false,
          z: 3,
          lineStyle: { color: "#fb923c", width: 2 },
          itemStyle: { color: "#fb923c" },
          emphasis: { disabled: true },
        },
        {
          name: "EF",
          type: "scatter",
          data: scatter,
          symbolSize: 7,
          z: 4,
          itemStyle: {
            color: "#22d3ee",
            borderColor: "#071018",
            borderWidth: 1.2,
            opacity: 0.86,
          },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [points]);

  return <Chart option={option} className="h-full w-full" />;
}
