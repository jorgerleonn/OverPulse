import type { Metadata } from "next";
import { SettingsView } from "@/components/settings/settings-view";
import { requireViewer } from "@/lib/auth";
import { getUserSettings } from "@/lib/data/settings";

export const metadata: Metadata = {
  title: "Ajustes",
  description:
    "Configura FC máxima y en reposo, umbral, zonas, suavizado de elevación, histéresis de desnivel y ventana de pendiente; recalcula tus métricas.",
};

export default async function SettingsPage() {
  const viewer = await requireViewer();
  const settings = await getUserSettings(viewer);

  return <SettingsView settings={settings} isDemo={viewer.isDemo} />;
}
