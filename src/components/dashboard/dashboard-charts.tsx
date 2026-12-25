"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { Chart } from "@/components/charts/chart";
import type { FitnessPoint } from "@/lib/analytics/load";
import type { VolumeBucket } from "@/lib/dashboard";
import { formatClock, formatDistance, formatElevation, formatNumber } from "@/lib/format";

const AXIS_LABEL = {
  color: "#64748b",
  fontSize: 9,
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
} as const;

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

function shortDateLabel(key: string): string {
  const date = new Date(`${key}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return key;
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]}`;
}

/* -------------------------------------------------------------------------- */
/* Volumen semanal / mensual                                                  */
/* -------------------------------------------------------------------------- */

export function VolumeChart({ buckets }: { buckets: VolumeBucket[] }) {
  const option = React.useMemo(() => {
    const labels = buckets.map((bucket) => bucket.label);
    const distanceData = buckets.map((bucket) => Math.round((bucket.distanceM / 1000) * 100) / 100);
    const elevationData = buckets.map((bucket) => Math.round(bucket.elevationGainM));

    const option = {
      animation: buckets.length <= 80,
      animationDuration: 450,
      textStyle: { fontFamily: "Inter, Segoe UI, system-ui, sans-serif" },
      grid: { left: 46, right: 46, top: 16, bottom: 30 },
      tooltip: {
        trigger: "axis",
        confine: true,
        transitionDuration: 0,
        backgroundColor: "transparent",
        borderWidth: 0,
        padding: 0,
        extraCssText: "box-shadow:none;",
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: "rgba(255,255,255,0.035)" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const bucket = index >= 0 && index < buckets.length ? buckets[index] : null;
          if (!bucket) return "";
          return `
            <div class="op-tooltip" style="min-width:172px">
              <p style="margin:0 0 6px;font-family:ui-monospace,monospace;font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#7b8a9e">${bucket.fullLabel}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:#7b8a9e">Distancia</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#ffb38a">${formatDistance(bucket.distanceM, "km", 2)}</span>
                <span style="color:#7b8a9e">Desnivel +</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#67e8f9">${formatElevation(bucket.elevationGainM)}</span>
                <span style="color:#7b8a9e">Tiempo</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${formatClock(bucket.movingTimeS)}</span>
                <span style="color:#7b8a9e">Sesiones</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${bucket.count}</span>
                <span style="color:#7b8a9e">Carga (rTSS)</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${formatNumber(bucket.rtss, 0)}</span>
              </div>
            </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "rgba(148,163,184,0.18)" } },
        axisLabel: {
          ...AXIS_LABEL,
          margin: 10,
          hideOverlap: true,
          interval: "auto",
        },
      },
      yAxis: [
        {
          type: "value",
          name: "km",
          nameTextStyle: { ...AXIS_LABEL, padding: [0, 0, 0, -28] },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { ...AXIS_LABEL, formatter: (value: number) => formatNumber(value, value < 10 && value % 1 !== 0 ? 1 : 0) },
          splitLine: { lineStyle: { color: "rgba(255,255,255,0.055)" } },
          minInterval: 1,
        },
        {
          type: "value",
          name: "m",
          nameTextStyle: { ...AXIS_LABEL, padding: [0, -28, 0, 0] },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { ...AXIS_LABEL, formatter: (value: number) => formatNumber(value, 0) },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Distancia",
          type: "bar",
          yAxisIndex: 0,
          data: distanceData,
          barMaxWidth: 28,
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "#ff8a4c" },
                { offset: 1, color: "rgba(252,82,0,0.36)" },
              ],
            },
          },
          emphasis: { itemStyle: { color: "#ff9a63" } },
        },
        {
          name: "Desnivel",
          type: "line",
          yAxisIndex: 1,
          data: elevationData,
          smooth: 0.25,
          showSymbol: buckets.length <= 16,
          symbol: "circle",
          symbolSize: 5,
          lineStyle: { color: "#22d3ee", width: 1.8 },
          itemStyle: { color: "#22d3ee", borderColor: "#071018", borderWidth: 1.5 },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [buckets]);

  return <Chart option={option} className="h-full w-full" />;
}

/* -------------------------------------------------------------------------- */
/* Fitness / Fatigue / Form (CTL · ATL · TSB)                                  */
/* -------------------------------------------------------------------------- */

export function FitnessChart({ points }: { points: FitnessPoint[] }) {
  const option = React.useMemo(() => {
    const labels = points.map((point) => shortDateLabel(point.date));
    const ctl = points.map((point) => Math.round(point.ctl * 10) / 10);
    const atl = points.map((point) => Math.round(point.atl * 10) / 10);
    const tsb = points.map((point) => {
      const value = Math.round(point.tsb * 10) / 10;
      return {
        value,
        itemStyle: {
          color: value >= 0 ? "rgba(52,211,153,0.52)" : "rgba(248,113,113,0.48)",
          borderRadius: value >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3],
        },
      };
    });

    const option = {
      animation: false,
      textStyle: { fontFamily: "Inter, Segoe UI, system-ui, sans-serif" },
      grid: { left: 42, right: 16, top: 16, bottom: 30 },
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
          lineStyle: { color: "rgba(255,255,255,0.22)", width: 1, type: "solid" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const point = index >= 0 && index < points.length ? points[index] : null;
          if (!point) return "";
          const tsb = point.tsb;
          return `
            <div class="op-tooltip" style="min-width:168px">
              <p style="margin:0 0 6px;font-family:ui-monospace,monospace;font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#7b8a9e">${formatCalendarDayLabel(point.date)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:#22d3ee">Fitness (CTL)</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${formatNumber(point.ctl, 1)}</span>
                <span style="color:#fb923c">Fatigue (ATL)</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${formatNumber(point.atl, 1)}</span>
                <span style="color:${tsb >= 0 ? "#34d399" : "#f87171"}">Form (TSB)</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#e2e8f0">${tsb > 0 ? "+" : ""}${formatNumber(tsb, 1)}</span>
                <span style="color:#7b8a9e">Carga del día</span><span style="text-align:right;font-family:ui-monospace,monospace;color:#cbd5e1">${formatNumber(point.load, 0)} rTSS</span>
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
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...AXIS_LABEL, formatter: (value: number) => formatNumber(value, 0) },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.055)" } },
      },
      series: [
        {
          name: "Form (TSB)",
          type: "bar",
          data: tsb,
          barMaxWidth: 14,
          z: 1,
          emphasis: { disabled: true },
        },
        {
          name: "Fitness (CTL)",
          type: "line",
          data: ctl,
          smooth: 0.25,
          showSymbol: false,
          z: 4,
          lineStyle: { color: "#22d3ee", width: 2 },
          itemStyle: { color: "#22d3ee" },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "rgba(34,211,238,0.12)" },
                { offset: 1, color: "rgba(34,211,238,0)" },
              ],
            },
          },
          emphasis: { disabled: true },
        },
        {
          name: "Fatigue (ATL)",
          type: "line",
          data: atl,
          smooth: 0.25,
          showSymbol: false,
          z: 3,
          lineStyle: { color: "#fb923c", width: 2 },
          itemStyle: { color: "#fb923c" },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [points]);

  return <Chart option={option} className="h-full w-full" />;
}

function formatCalendarDayLabel(key: string): string {
  const date = new Date(`${key}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return key;
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
