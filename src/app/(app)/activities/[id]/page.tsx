import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActivityDetailView } from "@/components/activity/activity-detail-view";
import { requireViewer } from "@/lib/auth";
import { getActivityDetail } from "@/lib/data/activities";
import { getUserSettings } from "@/lib/data/settings";

export const metadata: Metadata = {
  title: "Detalle de actividad",
  description:
    "Mapa coloreado por pendiente, ritmo, GAP, FC, cadencia, elevación o potencia, con perfil sincronizado, splits, best efforts y zonas.",
};

interface ActivityPageProps {
  params: Promise<{ id: string }>;
}

export default async function ActivityDetailPage({ params }: ActivityPageProps) {
  const { id } = await params;
  const viewer = await requireViewer();
  const detail = await getActivityDetail(viewer, id);
  if (!detail) notFound();
  const settings = await getUserSettings(viewer);

  return (
    <ActivityDetailView
      key={detail.activity.id}
      detail={detail}
      units={settings.units}
      isDemo={viewer.isDemo}
    />
  );
}
