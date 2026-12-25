"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  ChevronRight,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  Map as MapIcon,
  Settings,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { Viewer } from "@/lib/auth";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Panel",
    shortLabel: "Panel",
    icon: LayoutDashboard,
    description: "Resumen y forma",
  },
  {
    href: "/import",
    label: "Importar",
    shortLabel: "Importar",
    icon: UploadCloud,
    description: "FIT, ZIP y Strava",
  },
  {
    href: "/heatmap",
    label: "Mapa de calor",
    shortLabel: "Mapa",
    icon: MapIcon,
    description: "Rutas y densidad",
  },
  {
    href: "/analytics",
    label: "Progreso",
    shortLabel: "Progreso",
    icon: BarChart3,
    description: "Récords y evolución",
  },
  {
    href: "/settings",
    label: "Ajustes",
    shortLabel: "Ajustes",
    icon: Settings,
    description: "Zonas y modelo",
  },
];

function isItemActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/" || pathname.startsWith("/activities");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5 outline-none">
      <span className="relative flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff7a33] to-[#e63e00] shadow-[0_10px_28px_-10px_rgba(252,82,0,0.9)] transition-transform group-hover:scale-[1.03]">
        <Activity className="size-5 text-[#1c0900]" strokeWidth={2.6} />
        <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-[#090c11] bg-cyan-300" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-bold tracking-[0.16em] text-white">OVERPULSE</span>
          <span className="mt-1 font-mono text-[9px] tracking-[0.24em] text-muted-foreground">
            RUN TELEMETRY
          </span>
        </span>
      )}
    </Link>
  );
}

function NavLinks({
  pathname,
  onNavigate,
  className,
}: {
  pathname: string;
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <nav className={cn("flex flex-col gap-1", className)} aria-label="Navegación principal">
      {NAV_ITEMS.map((item) => {
        const active = isItemActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              active
                ? "bg-white/[0.065] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                : "text-slate-400 hover:bg-white/[0.035] hover:text-slate-100",
            )}
          >
            {active && (
              <span className="absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary shadow-[0_0_14px_rgba(252,82,0,0.9)]" />
            )}
            <Icon
              className={cn(
                "size-[18px] shrink-0 transition-colors",
                active ? "text-primary" : "text-slate-500 group-hover:text-slate-200",
              )}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium leading-tight">{item.label}</span>
              <span
                className={cn(
                  "mt-0.5 truncate text-[10px] leading-tight",
                  active ? "text-slate-400" : "text-slate-600",
                )}
              >
                {item.description}
              </span>
            </span>
            {active && <ChevronRight className="size-3.5 text-primary/80" />}
          </Link>
        );
      })}
    </nav>
  );
}

function useSignOut() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  const signOut = React.useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      router.push("/login");
      return;
    }
    setPending(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success("Sesión cerrada");
      router.replace("/login");
      router.refresh();
    } catch (error) {
      toast.error("No se pudo cerrar la sesión", {
        description: error instanceof Error ? error.message : "Inténtalo de nuevo.",
      });
    } finally {
      setPending(false);
    }
  }, [router]);

  return { signOut, pending };
}

function SidebarFooter({ viewer }: { viewer: Viewer }) {
  const { signOut, pending } = useSignOut();
  const initial = (viewer.displayName || viewer.email || "R").slice(0, 1).toUpperCase();

  return (
    <div className="mt-auto flex flex-col gap-3">
      {viewer.isDemo ? (
        <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.055] p-3">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-amber-200">
            <Flame className="size-3.5" />
            MODO DEMO
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-amber-100/60">
            Datos sintéticos. Añade Supabase en{" "}
            <code className="font-mono text-amber-100/80">.env.local</code> para guardar tus
            actividades.
          </p>
          <Link
            href="/login"
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-amber-200 underline-offset-4 hover:underline"
          >
            Ver configuración <ChevronRight className="size-3" />
          </Link>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-1 text-[10px] text-emerald-300/80">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
          </span>
          Supabase conectado · RLS activo
        </div>
      )}

      <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-white/[0.025] p-2.5">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-slate-700 to-slate-900 text-xs font-bold text-white ring-1 ring-white/10">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-slate-200">
            {viewer.displayName || (viewer.isDemo ? "Corredor demo" : "Atleta")}
          </p>
          <p className="truncate text-[10px] text-muted-foreground">{viewer.email ?? "—"}</p>
        </div>
        {!viewer.isDemo && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={signOut}
            disabled={pending}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
          >
            <LogOut className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function AppShell({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  // Cierra el drawer móvil al pulsar cualquier enlace.
  const handleNavigate = React.useCallback(() => setMobileOpen(false), []);

  return (
    <div className="min-h-dvh bg-background">
      {/* Sidebar de escritorio */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-white/[0.055] bg-[#080b10]/95 px-4 py-5 backdrop-blur-xl lg:flex">
        <div className="px-1.5">
          <Brand />
        </div>
        <div className="mt-8 flex-1 overflow-y-auto">
          <p className="mb-2 px-3 font-mono text-[9px] tracking-[0.22em] text-slate-600 uppercase">
            Navegación
          </p>
          <NavLinks pathname={pathname} />
        </div>
        <SidebarFooter viewer={viewer} />
      </aside>

      {/* Topbar móvil */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between border-b border-white/[0.06] bg-[#080b10]/90 px-4 backdrop-blur-xl lg:hidden">
        <Brand />
        <div className="flex items-center gap-2">
          {viewer.isDemo && (
            <Badge variant="warning" className="hidden sm:inline-flex">
              Demo
            </Badge>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Abrir menú"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
        </div>
      </header>

      {/* Drawer móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            aria-label="Cerrar menú"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[84vw] animate-[op-slide-in_220ms_cubic-bezier(0.22,1,0.36,1)] flex-col border-r border-white/10 bg-[#090d13] px-4 py-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <Brand />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Cerrar menú"
                onClick={() => setMobileOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="mt-7 flex-1 overflow-y-auto">
              <NavLinks pathname={pathname} onNavigate={handleNavigate} />
            </div>
            <SidebarFooter viewer={viewer} />
          </aside>
        </div>
      )}

      {/* Contenido */}
      <div className="flex min-h-dvh flex-col pb-[68px] lg:pl-60 lg:pb-0">
        <main className="flex min-h-0 flex-1 flex-col pt-14 lg:pt-0">{children}</main>
      </div>

      {/* Navegación inferior móvil */}
      <nav
        aria-label="Navegación rápida"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[64px] grid-cols-5 border-t border-white/[0.07] bg-[#080b10]/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const active = isItemActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors",
                active ? "text-primary" : "text-slate-500 hover:text-slate-300",
              )}
            >
              {active && (
                <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-primary shadow-[0_0_12px_rgba(252,82,0,0.9)]" />
              )}
              <Icon className="size-[19px]" />
              {item.shortLabel}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
