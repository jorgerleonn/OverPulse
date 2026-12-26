"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { Chart } from "@/components/charts/chart";
import { useChartTokens } from "@/components/theme/theme-provider";
import type { FitnessPoint } from "@/lib/analytics/load";
import type { VolumeBucket } from "@/lib/dashboard";
import { formatClock, formatDistance, formatElevation, formatNumber } from "@/lib/format";
import { CHART_FONT_FAMILY, CHART_MONO_FONT_FAMILY, hexToRgba } from "@/lib/theme";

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
  const tokens = useChartTokens();

  const option = React.useMemo(() => {
    const labels = buckets.map((bucket) => bucket.label);
    const distanceData = buckets.map((bucket) => Math.round((bucket.distanceM / 1000) * 100) / 100);
    const elevationData = buckets.map((bucket) => Math.round(bucket.elevationGainM));
    const axisLabel = {
      color: tokens.text,
      fontSize: 10,
      fontFamily: CHART_MONO_FONT_FAMILY,
    };
    const mutedLabel = tokens.muted;
    const pointerColor = tokens.mode === "dark" ? "rgba(255,255,255,0.04)" : "rgba(16,24,40,0.035)";

    const option = {
      animation: buckets.length <= 80,
      animationDuration: 350,
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      grid: { left: 44, right: 44, top: 18, bottom: 28 },
      tooltip: {
        trigger: "axis",
        confine: true,
        transitionDuration: 0,
        backgroundColor: "transparent",
        borderWidth: 0,
        padding: 0,
        extraCssText: "box-shadow:none;",
        axisPointer: { type: "shadow", shadowStyle: { color: pointerColor } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const bucket = index >= 0 && index < buckets.length ? buckets[index] : null;
          if (!bucket) return "";
          return `
            <div class="op-tooltip" style="min-width:176px">
              <p style="margin:0 0 6px;font-family:${CHART_MONO_FONT_FAMILY};font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:${mutedLabel}">${bucket.fullLabel}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:${mutedLabel}">Distancia</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.accent}">${formatDistance(bucket.distanceM, "km", 2)}</span>
                <span style="color:${mutedLabel}">Desnivel +</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.info}">${formatElevation(bucket.elevationGainM)}</span>
                <span style="color:${mutedLabel}">Tiempo</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatClock(bucket.movingTimeS)}</span>
                <span style="color:${mutedLabel}">Sesiones</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${bucket.count}</span>
                <span style="color:${mutedLabel}">Carga (rTSS)</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatNumber(bucket.rtss, 0)}</span>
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
      yAxis: [
        {
          type: "value",
          name: "km",
          nameTextStyle: { ...axisLabel, padding: [0, 0, 0, -24] },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            ...axisLabel,
            formatter: (value: number) =>
              formatNumber(value, value < 10 && value % 1 !== 0 ? 1 : 0),
          },
          splitLine: { lineStyle: { color: tokens.grid } },
          minInterval: 1,
        },
        {
          type: "value",
          name: "m",
          nameTextStyle: { ...axisLabel, padding: [0, -24, 0, 0] },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { ...axisLabel, formatter: (value: number) => formatNumber(value, 0) },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Distancia",
          type: "bar",
          yAxisIndex: 0,
          data: distanceData,
          barMaxWidth: 22,
          itemStyle: {
            borderRadius: [3, 3, 0, 0],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: tokens.accent },
                { offset: 1, color: hexToRgba(tokens.accent, 0.45) },
              ],
            },
          },
          emphasis: { itemStyle: { color: tokens.accent } },
        },
        {
          name: "Desnivel",
          type: "line",
          yAxisIndex: 1,
          data: elevationData,
          smooth: 0.2,
          showSymbol: buckets.length <= 16,
          symbol: "circle",
          symbolSize: 4,
          lineStyle: { color: tokens.info, width: 1.4 },
          itemStyle: { color: tokens.info, borderColor: tokens.symbolBorder, borderWidth: 1 },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [buckets, tokens]);

  return <Chart option={option} className="h-full w-full" />;
}

/* -------------------------------------------------------------------------- */
/* Fitness / Fatigue / Form (CTL · ATL · TSB)                                  */
/* -------------------------------------------------------------------------- */

export function FitnessChart({ points }: { points: FitnessPoint[] }) {
  const tokens = useChartTokens();

  const option = React.useMemo(() => {
    const labels = points.map((point) => shortDateLabel(point.date));
    const ctl = points.map((point) => Math.round(point.ctl * 10) / 10);
    const atl = points.map((point) => Math.round(point.atl * 10) / 10);
    const positiveBar = hexToRgba(tokens.positive, tokens.mode === "dark" ? 0.42 : 0.32);
    const negativeBar = hexToRgba(tokens.negative, tokens.mode === "dark" ? 0.4 : 0.28);
    const tsb = points.map((point) => {
      const value = Math.round(point.tsb * 10) / 10;
      return {
        value,
        itemStyle: {
          color: value >= 0 ? positiveBar : negativeBar,
          borderRadius: value >= 0 ? [2, 2, 0, 0] : [0, 0, 2, 2],
        },
      };
    });
    const axisLabel = {
      color: tokens.text,
      fontSize: 10,
      fontFamily: CHART_MONO_FONT_FAMILY,
    };
    const pointerColor = tokens.mode === "dark" ? "rgba(255,255,255,0.2)" : "rgba(16,24,40,0.2)";

    const option = {
      animation: false,
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      grid: { left: 42, right: 16, top: 18, bottom: 28 },
      tooltip: {
        trigger: "axis",
        confine: true,
        transitionDuration: 0,
        backgroundColor: "transparent",
        borderWidth: 0,
        padding: 0,
        extraCssText: "box-shadow:none;",
        axisPointer: { type: "line", lineStyle: { color: pointerColor, width: 1, type: "solid" } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const index = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const point = index >= 0 && index < points.length ? points[index] : null;
          if (!point) return "";
          const tsb = point.tsb;
          return `
            <div class="op-tooltip" style="min-width:172px">
              <p style="margin:0 0 6px;font-family:${CHART_MONO_FONT_FAMILY};font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:${tokens.muted}">${formatCalendarDayLabel(point.date)}</p>
              <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-size:11px">
                <span style="color:${tokens.accent}">Fitness (CTL)</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatNumber(point.ctl, 1)}</span>
                <span style="color:${tokens.warning}">Fatigue (ATL)</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatNumber(point.atl, 1)}</span>
                <span style="color:${tsb >= 0 ? tokens.positive : tokens.negative}">Form (TSB)</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${tsb > 0 ? "+" : ""}${formatNumber(tsb, 1)}</span>
                <span style="color:${tokens.muted}">Carga del día</span><span style="text-align:right;font-family:${CHART_MONO_FONT_FAMILY};color:${tokens.textStrong}">${formatNumber(point.load, 0)} rTSS</span>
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
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabel, formatter: (value: number) => formatNumber(value, 0) },
        splitLine: { lineStyle: { color: tokens.grid } },
      },
      series: [
        {
          name: "Form (TSB)",
          type: "bar",
          data: tsb,
          barMaxWidth: 12,
          z: 1,
          emphasis: { disabled: true },
        },
        {
          name: "Fitness (CTL)",
          type: "line",
          data: ctl,
          smooth: 0.2,
          showSymbol: false,
          z: 4,
          lineStyle: { color: tokens.accent, width: 1.6 },
          itemStyle: { color: tokens.accent },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: hexToRgba(tokens.accent, tokens.mode === "dark" ? 0.12 : 0.08) },
                { offset: 1, color: hexToRgba(tokens.accent, 0) },
              ],
            },
          },
          emphasis: { disabled: true },
        },
        {
          name: "Fatigue (ATL)",
          type: "line",
          data: atl,
          smooth: 0.2,
          showSymbol: false,
          z: 3,
          lineStyle: { color: tokens.warning, width: 1.5 },
          itemStyle: { color: tokens.warning },
          emphasis: { disabled: true },
        },
      ],
    };
    return option as unknown as EChartsOption;
  }, [points, tokens]);

  return <Chart option={option} className="h-full w-full" />;
}

function formatCalendarDayLabel(key: string): string {
  const date = new Date(`${key}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return key;
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
