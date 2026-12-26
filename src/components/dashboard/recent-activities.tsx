"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ActivityRecord, Units } from "@/lib/analytics/types";
import type { HrZonePercents } from "@/lib/analytics/zones";
import {
  formatClock,
  formatDateShort,
  formatDistance,
  formatElevation,
  formatNumber,
  formatPace,
  formatPercent,
  sportLabel,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { ZONE_COLORS } from "@/lib/zone-palette";

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function HrZoneGrid({
  percents,
  className,
}: {
  percents: HrZonePercents | undefined;
  className?: string;
}) {
  if (!percents) {
    return (
      <span
        className="font-mono text-[10px] text-faint"
        title="Sin datos de frecuencia cardíaca"
      >
        —
      </span>
    );
  }

  const label = percents
    .map((percent, index) => `Z${index + 1} ${formatPercent(percent, 1)}`)
    .join(" · ");

  return (
    <div
      role="img"
      aria-label={`Zonas cardiacas: ${label}`}
      title={`Zonas cardiacas · ${label}`}
      className={cn("grid grid-cols-5 gap-1", className)}
    >
      {percents.map((percent, index) => (
        <div key={index} className="flex min-w-0 flex-col items-center gap-0.5">
          <span
            className="h-1 w-full rounded-full"
            style={{
              backgroundColor: ZONE_COLORS[index],
              opacity: percent > 0 ? 0.95 : 0.2,
            }}
          />
          <span className="font-mono text-[8px] leading-none text-muted-foreground">Z{index + 1}</span>
          <span className="font-numeric text-[9.5px] leading-none text-foreground">
            {formatNumber(percent, percent > 0 && percent < 10 ? 1 : 0)}%
          </span>
        </div>
      ))}
    </div>
  );
}

function HrZoneInline({ percents }: { percents: HrZonePercents }) {
  const detail = percents
    .map((percent, index) => `Z${index + 1} ${formatPercent(percent, 1)}`)
    .join(" · ");
  return (
    <div
      role="img"
      aria-label={`Zonas cardiacas: ${detail}`}
      title={`Zonas cardiacas · ${detail}`}
      className="mt-1.5 flex items-center gap-2"
    >
      <span className="flex h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full bg-surface-subtle ring-1 ring-border ring-inset">
        {percents.map((percent, index) =>
          percent > 0 ? (
            <span
              key={index}
              style={{
                width: `${Math.min(100, percent)}%`,
                backgroundColor: ZONE_COLORS[index],
              }}
            />
          ) : null,
        )}
      </span>
      <span className="font-mono overflow-hidden text-[9px] tracking-tight text-ellipsis whitespace-nowrap text-muted-foreground">
        {percents
          .map(
            (percent, index) =>
              `Z${index + 1} ${formatNumber(percent, percent > 0 && percent < 10 ? 1 : 0)}%`,
          )
          .join(" · ")}
      </span>
    </div>
  );
}

export function RecentActivitiesTable({
  activities,
  units,
  hrZonePercentsByActivity = {},
}: {
  activities: ActivityRecord[];
  units: Units;
  hrZonePercentsByActivity?: Record<string, HrZonePercents>;
}) {
  const [query, setQuery] = React.useState("");
  const [sport, setSport] = React.useState("all");

  const sportOptions = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const activity of activities) {
      counts.set(activity.sport_type, (counts.get(activity.sport_type) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([type, count]) => ({ value: type, label: `${sportLabel(type)} (${count})` }));
  }, [activities]);

  const filtered = React.useMemo(() => {
    const needle = normalizeText(query.trim());
    return activities.filter((activity) => {
      if (sport !== "all" && activity.sport_type !== sport) return false;
      if (!needle) return true;
      const route =
        typeof activity.metadata?.route === "string" ? activity.metadata.route : "";
      const haystack = normalizeText(
        `${activity.name} ${sportLabel(activity.sport_type)} ${route} ${formatDateShort(activity.started_at)}`,
      );
      return haystack.includes(needle);
    });
  }, [activities, query, sport]);

  const hasFilters = query.trim().length > 0 || sport !== "all";
  const clearFilters = () => {
    setQuery("");
    setSport("all");
  };

  return (
    <div>
      {/* Filtros */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nombre, deporte o ruta…"
            aria-label="Buscar actividades"
            className="h-9 pl-9 text-[13px]"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select value={sport} onValueChange={setSport}>
            <SelectTrigger className="h-9 w-[170px] text-[12px]" aria-label="Filtrar por deporte">
              <SelectValue placeholder="Deporte" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los deportes</SelectItem>
              {sportOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              Limpiar
            </Button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-subtle px-5 py-10 text-center">
          <p className="text-[13px] font-medium text-foreground/80">
            {activities.length === 0
              ? "Sin actividades en este periodo"
              : "Ninguna actividad coincide con el filtro"}
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
            {activities.length === 0
              ? "Prueba a ampliar el periodo o importa nuevos archivos FIT."
              : "Prueba con otro término de búsqueda o cambia el deporte."}
          </p>
          {hasFilters && (
            <Button type="button" variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
              Quitar filtros
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Tabla escritorio */}
          <div className="hidden overflow-hidden rounded-xl border border-border md:block">
            <div className="max-h-[500px] overflow-auto">
              <Table className="min-w-[920px]">
                <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_rgba(255,255,255,0.06)]">
                  <TableRow className="border-0 hover:bg-transparent">
                    <TableHead className="px-4">Fecha</TableHead>
                    <TableHead>Actividad</TableHead>
                    <TableHead className="text-right">Distancia</TableHead>
                    <TableHead className="text-right">Tiempo</TableHead>
                    <TableHead className="text-right">Ritmo</TableHead>
                    <TableHead className="text-right">GAP</TableHead>
                    <TableHead className="text-right">D+</TableHead>
                    <TableHead className="text-right">FC</TableHead>
                    <TableHead className="text-right">Carga</TableHead>
                    <TableHead className="w-10 px-4" aria-label="Abrir detalle" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((activity) => {
                    const isTrail = activity.sport_type === "trail_running";
                    return (
                      <TableRow key={activity.id} className="group border-border">
                        <TableCell className="px-4 text-[11.5px] whitespace-nowrap text-muted-foreground">
                          {formatDateShort(activity.started_at)}
                        </TableCell>
                        <TableCell className="max-w-[420px]">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/activities/${activity.id}`}
                              className="truncate text-[13px] font-medium text-foreground transition-colors outline-none hover:text-primary focus-visible:underline"
                              title={activity.name}
                            >
                              {activity.name}
                            </Link>
                            {isTrail && (
                              <Badge variant="success" className="shrink-0">
                                Trail
                              </Badge>
                            )}
                          </div>
                          {hrZonePercentsByActivity[activity.id] ? (
                            <HrZoneInline percents={hrZonePercentsByActivity[activity.id]} />
                          ) : (
                            <p className="mt-1 font-mono text-[9px] text-faint">Sin datos de FC</p>
                          )}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground">
                          {formatDistance(activity.distance_m, units)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground/80">
                          {formatClock(activity.moving_time_s)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground">
                          {formatPace(activity.avg_pace_s_km, units, false)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-info">
                          {formatPace(activity.avg_gap_s_km, units, false)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground/80">
                          {formatElevation(activity.elevation_gain_m)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground/80">
                          {activity.avg_hr !== null ? Math.round(activity.avg_hr) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12.5px] text-foreground/80">
                          {formatNumber(activity.rtss, 0)}
                        </TableCell>
                        <TableCell className="px-4 text-right">
                          <Link
                            href={`/activities/${activity.id}`}
                            aria-label={`Abrir detalle de ${activity.name}`}
                            className="inline-flex size-7 items-center justify-center rounded-md text-faint transition-colors group-hover:bg-surface-hover group-hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                          >
                            <ChevronRight className="size-4" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Tarjetas móvil */}
          <ul className="space-y-2.5 md:hidden">
            {filtered.map((activity) => (
              <li key={activity.id}>
                <Link
                  href={`/activities/${activity.id}`}
                  className={cn(
                    "block rounded-xl border border-border bg-surface-subtle p-3.5 transition-colors hover:border-primary/30 hover:bg-primary/[0.035]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-foreground">{activity.name}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                        {formatDateShort(activity.started_at)} · {sportLabel(activity.sport_type)}
                      </p>
                    </div>
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-faint" />
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: "Dist.", value: formatDistance(activity.distance_m, units) },
                      { label: "Tiempo", value: formatClock(activity.moving_time_s) },
                      { label: "Ritmo", value: formatPace(activity.avg_pace_s_km, units, false) },
                      { label: "GAP", value: formatPace(activity.avg_gap_s_km, units, false) },
                    ].map((item) => (
                      <div key={item.label} className="rounded-lg bg-surface-subtle px-1 py-1.5">
                        <p className="text-[9px] tracking-wider text-muted-foreground uppercase">{item.label}</p>
                        <p className="font-numeric mt-0.5 truncate text-[11.5px] text-foreground">
                          {item.value}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 rounded-lg border border-border bg-surface-subtle px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">
                        Zonas cardiacas
                      </span>
                      <span className="font-mono text-[8.5px] text-faint">
                        % del tiempo con pulso
                      </span>
                    </div>
                    <div className="mt-1.5">
                      {hrZonePercentsByActivity[activity.id] ? (
                        <HrZoneGrid
                          percents={hrZonePercentsByActivity[activity.id]}
                          className="w-full"
                        />
                      ) : (
                        <span className="font-mono text-[9.5px] text-faint">
                          Sin datos de frecuencia cardíaca
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          <p className="mt-3 text-[10.5px] text-faint">
            Mostrando <span className="font-numeric text-muted-foreground">{filtered.length}</span> de{" "}
            <span className="font-numeric text-muted-foreground">{activities.length}</span> actividades del
            periodo. Pulsa una actividad para abrir su telemetría completa.
          </p>
        </>
      )}
    </div>
  );
}
