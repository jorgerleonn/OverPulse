import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import type { ActivityRecord } from "@/lib/analytics/types";
import { requireViewer } from "@/lib/auth";
import { getActivities } from "@/lib/data/activities";
import { getUserSettings } from "@/lib/data/settings";

export const metadata: Metadata = {
  title: "Panel",
  description:
    "KPIs de volumen, desnivel, ritmo y GAP, curva de forma CTL/ATL/TSB, calendario de constancia y actividades recientes.",
};

export default async function DashboardPage() {
  const viewer = await requireViewer();

  let activities: ActivityRecord[] = [];
  let loadError: string | null = null;
  try {
    activities = await getActivities(viewer);
  } catch (error) {
    loadError =
      error instanceof Error ? error.message : "No se pudieron cargar las actividades.";
  }

  const settings = await getUserSettings(viewer);
  const nowIso = new Date().toISOString();

  return (
    <DashboardView
      activities={activities}
      units={settings.units}
      isDemo={viewer.isDemo}
      nowIso={nowIso}
      loadError={loadError}
    />
  );
}
