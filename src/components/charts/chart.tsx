"use client";

import dynamic from "next/dynamic";

/**
 * ECharts se carga solo en cliente para evitar tocar `window`/DOM durante el
 * render en servidor. El placeholder mantiene la altura del contenedor.
 */
export const Chart = dynamic(() => import("@/components/charts/echart").then((mod) => mod.EChart), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-xl bg-surface-subtle" />,
});

export type { EChartInstance, EChartProps } from "@/components/charts/echart";
