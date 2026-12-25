import type { Metadata } from "next";
import { AnalyticsView, type AnalyticsItem } from "@/components/analytics/analytics-view";
import { requireViewer } from "@/lib/auth";
import { getActivityAnalyticsItems } from "@/lib/data/activities";
import { getUserSettings } from "@/lib/data/settings";

export const metadata: Metadata = {
  title: "Progreso",
  description:
    "Récords personales de best efforts, progresión de eficiencia velocidad-FC, resumen mensual y anual y mapa de constancia de 52 semanas.",
};

export default async function AnalyticsPage() {
  const viewer = await requireViewer();

  let items: AnalyticsItem[] = [];
  let loadError: string | null = null;
  try {
    const full = await getActivityAnalyticsItems(viewer);
    items = full.map(({ activity, bestEfforts }) => ({ activity, bestEfforts }));
  } catch (error) {
    loadError =
      error instanceof Error ? error.message : "No se pudieron cargar los datos de progreso.";
  }

  const settings = await getUserSettings(viewer);

  return (
    <AnalyticsView
      items={items}
      units={settings.units}
      isDemo={viewer.isDemo}
      nowIso={new Date().toISOString()}
      loadError={loadError}
    />
  );
}
