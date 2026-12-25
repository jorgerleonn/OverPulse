import { requireViewer } from "@/lib/auth";
import { AppShell } from "@/components/layout/app-shell";

/** La app depende de sesión, fecha actual y datos privados: siempre dinámica. */
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  return <AppShell viewer={viewer}>{children}</AppShell>;
}
