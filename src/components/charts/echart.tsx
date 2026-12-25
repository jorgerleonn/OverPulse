"use client";

import * as React from "react";
import type { EChartsOption } from "echarts";
import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import {
  AxisPointerComponent,
  DataZoomComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TitleComponent,
  TooltipComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { cn } from "@/lib/utils";

echarts.use([
  LineChart,
  BarChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  TitleComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  GraphicComponent,
  AxisPointerComponent,
  CanvasRenderer,
]);

export type EChartInstance = ReturnType<typeof echarts.init>;

export interface EChartProps {
  option: EChartsOption;
  className?: string;
  style?: React.CSSProperties;
  /** Eventos ECharts (p. ej. `updateAxisPointer`, `globalout`). */
  events?: Record<string, (params: unknown) => void>;
  onReady?: (chart: EChartInstance) => void;
  notMerge?: boolean;
}

/**
 * Wrapper mínimo de ECharts modular (canvas). Se importa de forma dinámica
 * desde `Chart` para no ejecutar ECharts durante el SSR.
 */
export function EChart({ option, className, style, events, onReady, notMerge }: EChartProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<EChartInstance | null>(null);
  const eventsRef = React.useRef(events);
  const onReadyRef = React.useRef(onReady);

  React.useEffect(() => {
    eventsRef.current = events;
    onReadyRef.current = onReady;
  });

  React.useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    let chart: EChartInstance;
    try {
      chart = echarts.init(element, undefined, { renderer: "canvas" });
    } catch {
      return;
    }
    chartRef.current = chart;

    const eventBus = chart as unknown as {
      on: (event: string, handler: (params: unknown) => void) => void;
      off: (event: string, handler: (params: unknown) => void) => void;
    };
    const handlers: Array<{ name: string; handler: (params: unknown) => void }> = [];
    for (const name of Object.keys(eventsRef.current ?? {})) {
      const handler = (params: unknown) => {
        eventsRef.current?.[name]?.(params);
      };
      eventBus.on(name, handler);
      handlers.push({ name, handler });
    }

    const observer = new ResizeObserver(() => {
      if (!chart.isDisposed()) chart.resize();
    });
    observer.observe(element);
    onReadyRef.current?.(chart);

    return () => {
      observer.disconnect();
      for (const { name, handler } of handlers) {
        try {
          eventBus.off(name, handler);
        } catch {
          // el chart ya puede estar dispuesto
        }
      }
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    chart.setOption(option, { notMerge: notMerge ?? false, lazyUpdate: true });
  }, [option, notMerge]);

  return <div ref={containerRef} className={cn("h-full w-full", className)} style={style} />;
}
