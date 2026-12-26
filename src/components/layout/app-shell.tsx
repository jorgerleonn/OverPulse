"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LogOut,
  Menu,
  Moon,
  Palette,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { OverPulseMark } from "@/components/brand/overpulse-mark";
import { useTheme } from "@/components/theme/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Viewer } from "@/lib/auth";
import { ACCENT_OPTIONS, normalizeAccent } from "@/lib/theme";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Panel" },
  { href: "/analytics", label: "Progreso" },
  { href: "/heatmap", label: "Mapa de calor" },
  { href: "/import", label: "Importar" },
];

function isItemActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname.startsWith("/activities");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Brand() {
  return (
    <Link
      href="/"
      className="flex shrink-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      aria-label="OverPulse · Panel"
    >
      <OverPulseMark className="size-8" />
      <span className="text-[13px] leading-none font-bold tracking-[0.16em] text-foreground">
        OVERPULSE
      </span>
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
    <nav className={cn("items-center gap-0.5", className)} aria-label="Navegación principal">
      {NAV_ITEMS.map((item) => {
        const active = isItemActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const next = theme === "dark" ? "claro" : "oscuro";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={toggleTheme}
      aria-label={`Cambiar a modo ${next}`}
      title={`Cambiar a modo ${next}`}
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

function AccentPicker() {
  const { accent, accentOption, setAccent, theme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Color de acento: ${accentOption.label}`}
          title={`Color de acento: ${accentOption.label}`}
        >
          <span className="relative inline-flex items-center justify-center">
            <Palette className="size-4" />
            <span
              className="absolute -right-1 -bottom-1 size-2 rounded-full ring-2 ring-background"
              style={{ backgroundColor: theme === "dark" ? accentOption.dark : accentOption.light }}
            />
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Color de acento</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={accent}
          onValueChange={(value) => setAccent(normalizeAccent(value))}
        >
          {ACCENT_OPTIONS.map((option) => (
            <DropdownMenuRadioItem key={option.id} value={option.id} className="gap-2">
              <span
                className="size-3 rounded-full ring-1 ring-border"
                style={{ backgroundColor: theme === "dark" ? option.dark : option.light }}
              />
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useSignOut() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  const signOut = React.useCallback(async () => {
    setPending(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("No se pudo cerrar la sesión.");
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

function ProfileMenu({ viewer }: { viewer: Viewer }) {
  const { signOut, pending } = useSignOut();
  const initial = (viewer.displayName || viewer.email || "R").slice(0, 1).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Cuenta y perfil"
          className="inline-flex size-8 items-center justify-center rounded-full bg-surface-subtle text-xs font-semibold text-foreground ring-1 ring-border transition-colors outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          {initial}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="normal-case tracking-normal">
          <span className="block truncate text-xs font-semibold text-foreground">
            {viewer.displayName || (viewer.isDemo ? "Corredor demo" : "Atleta")}
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-normal text-muted-foreground">
            {viewer.email ?? "—"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings" className="flex cursor-pointer items-center gap-2">
            <Settings className="size-4" /> Ajustes
          </Link>
        </DropdownMenuItem>
        {viewer.isDemo ? (
          <DropdownMenuItem asChild>
            <Link href="/login" className="flex cursor-pointer items-center gap-2">
              <span className="size-4 rounded-full bg-warning/70" /> Configurar base de datos
            </Link>
          </DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={(event) => {
                event.preventDefault();
                void signOut();
              }}
              disabled={pending}
            >
              <LogOut className="size-4" /> {pending ? "Cerrando sesión…" : "Cerrar sesión"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const handleNavigate = React.useCallback(() => setMobileOpen(false), []);

  return (
    <div className="min-h-dvh bg-background">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[1480px] items-center justify-between gap-3 px-4 sm:px-6 md:h-16 lg:px-8">
          <Brand />
          <NavLinks pathname={pathname} className="hidden md:flex" />

          <div className="flex items-center gap-1">
            {viewer.isDemo && (
              <Badge variant="warning" className="mr-1 hidden sm:inline-flex">
                Demo
              </Badge>
            )}
            <ThemeToggle />
            <AccentPicker />
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="hidden sm:inline-flex"
            >
              <Link href="/settings" aria-label="Ajustes" title="Ajustes">
                <Settings className="size-4" />
              </Link>
            </Button>
            <ProfileMenu viewer={viewer} />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((value) => !value)}
            >
              {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
            </Button>
          </div>
        </div>

        {/* Navegación móvil desplegable: enlaces simples en una línea */}
        {mobileOpen && (
          <nav
            className="border-t border-border bg-background px-3 py-2 md:hidden"
            aria-label="Navegación móvil"
          >
            <NavLinks
              pathname={pathname}
              onNavigate={handleNavigate}
              className="flex flex-col items-stretch gap-0.5"
            />
          </nav>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col pt-14 md:pt-16">{children}</main>
    </div>
  );
}
