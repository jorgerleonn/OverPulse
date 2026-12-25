import type { Metadata } from "next";
import { HeatmapView } from "@/components/heatmap/heatmap-view";
import { requireViewer } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Mapa de calor",
  description:
    "Mapa de calor global de rutas con MapLibre GL: trazados neón superpuestos o densidad WebGL, filtros PostGIS y exportación PNG.",
};

export default async function HeatmapPage() {
  const viewer = await requireViewer();
  return <HeatmapView isDemo={viewer.isDemo} />;
}
