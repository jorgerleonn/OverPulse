"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  Download,
  Loader2,
  Map as MapIcon,
  Pencil,
  RefreshCw,
  StickyNote,
} from "lucide-react";
import { toast } from "sonner";
import { EditActivityDialog } from "@/components/activity/edit-activity-dialog";
import { SplitsCard } from "@/components/activity/activity-splits";
import { ChartInfo } from "@/components/charts/chart-info";
import { CHART_GUIDES } from "@/lib/chart-guides";
import {
  BestEffortsCard,
  GradeDistributionCard,
  ZonesCard,
} from "@/components/activity/activity-side-panels";
import {
  SyncedProfileChart,
  type ChartHoverState,
} from "@/components/activity/synced-profile-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityDetail, StreamColumns, Units } from "@/lib/analytics/types";
import {
  formatClock,
  formatDateMedium,
  formatDistance,
  formatElevation,
  formatNumber,
  formatPace,
  formatPaceValue,
  formatPercent,
  formatPercentSigned,
  formatTime,
  sportLabel,
} from "@/lib/format";
import { MAP_METRIC_OPTIONS, type MapMetric } from "@/lib/map-metrics";
import { cn } from "@/lib/utils";

const ActivityMap = dynamic(
  () => import("@/components/activity/activity-map-client").then((mod) => mod.ActivityMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-card">
        <Loader2 className="size-5 animate-spin text-primary" />
      </div>
    ),
  },
);

export interface ActivityDetailViewProps {
  detail: ActivityDetail;
  units: Units;
  isDemo: boolean;
}

const EMPTY_COLUMNS: StreamColumns = {
  t: [],
  lat: [],
  lon: [],
  dist: [],
  alt: [],
  alt_smooth: [],
  vel: [],
  grade: [],
  gap_pace: [],
  hr: [],
  cad: [],
  pwr: [],
};

function normalizeColumns(raw: StreamColumns | null | undefined): StreamColumns {
  if (!raw) return EMPTY_COLUMNS;
  return {
    t: Array.isArray(raw.t) ? raw.t : [],
    lat: Array.isArray(raw.lat) ? raw.lat : [],
    lon: Array.isArray(raw.lon) ? raw.lon : [],
    dist: Array.isArray(raw.dist) ? raw.dist : [],
    alt: Array.isArray(raw.alt) ? raw.alt : [],
    alt_smooth: Array.isArray(raw.alt_smooth) ? raw.alt_smooth : [],
    vel: Array.isArray(raw.vel) ? raw.vel : [],
    grade: Array.isArray(raw.grade) ? raw.grade : [],
    gap_pace: Array.isArray(raw.gap_pace) ? raw.gap_pace : [],
    hr: Array.isArray(raw.hr) ? raw.hr : [],
    cad: Array.isArray(raw.cad) ? raw.cad : [],
    pwr: Array.isArray(raw.pwr) ? raw.pwr : [],
  };
}

function KpiCell({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 bg-card px-4 py-3.5">
      <p className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">{label}</p>
      <p className="font-numeric mt-1.5 truncate text-[16px] leading-tight font-semibold text-foreground sm:text-[17px]">
        {value}
      </p>
      {sub ? <p className="mt-1 truncate text-[10.5px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function HoverReadout({ index, columns }: { index: number; columns: StreamColumns }) {
  const km = (columns.dist[index] ?? 0) / 1000;
  const speed = columns.vel[index] ?? 0;
  const pace = speed > 0.05 && speed <= 12 ? 1000 / speed : null;
  const gap = columns.gap_pace[index] ?? null;
  const grade = columns.grade[index] ?? 0;
  const hr = columns.hr[index] ?? null;
  const cad = columns.cad[index] ?? null;
  const pwr = columns.pwr[index] ?? null;
  const altitude = columns.alt_smooth[index] ?? columns.alt[index] ?? null;

  const items: Array<{ label: string; value: string; className?: string }> = [
    { label: "km", value: formatNumber(km, 2) },
    { label: "t", value: formatClock(columns.t[index] ?? 0) },
    { label: "alt", value: altitude !== null ? `${Math.round(altitude)} m` : "—" },
    {
      label: "pend",
      value: formatPercentSigned(grade * 100, 1),
      className: "text-warning",
    },
    { label: "ritmo", value: formatPaceValue(pace, "km"), className: "text-primary" },
    { label: "gap", value: formatPaceValue(gap, "km"), className: "text-info" },
    { label: "fc", value: hr !== null ? `${Math.round(hr)}` : "—", className: "text-negative" },
    { label: "cad", value: cad !== null ? `${Math.round(cad)}` : "—", className: "text-chart-5" },
    { label: "pot", value: pwr !== null ? `${Math.round(pwr)} W` : "—" },
  ];

  return (
    <div
      className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-5.5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 shadow-2xl backdrop-blur-md"
      aria-live="polite"
    >
      {items.map((item, itemIndex) => (
        <span key={item.label} className="inline-flex items-baseline gap-1">
          {itemIndex > 0 && <span className="mr-2 hidden h-3 w-px bg-surface-subtle sm:inline-block" />}
          <span className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase">
            {item.label}
          </span>
          <span className={cn("font-numeric text-[11px] font-medium text-foreground", item.className)}>
            {item.value}
          </span>
        </span>
      ))}
    </div>
  );
}

export function ActivityDetailView({ detail, units, isDemo }: ActivityDetailViewProps) {
  const router = useRouter();
  const { activity, streams } = detail;
  const columns = React.useMemo(() => normalizeColumns(streams.points_json), [streams.points_json]);
  const splits = streams.splits_km ?? [];
  const efforts = streams.best_efforts ?? [];
  const gradeDistribution = streams.grade_distribution ?? [];

  const [mapMetric, setMapMetric] = React.useState<MapMetric>("grade");
  const [hover, setHover] = React.useState<ChartHoverState>({ index: null, origin: null });
  const [editOpen, setEditOpen] = React.useState(false);
  const [recalcing, setRecalcing] = React.useState(false);
  const [demoEdit, setDemoEdit] = React.useState<{ name: string; notes: string } | null>(null);

  const handleChartHover = React.useCallback((index: number | null) => {
    setHover({ index, origin: "chart" });
  }, []);

  const handleMapHover = React.useCallback((index: number | null) => {
    setHover({ index, origin: "map" });
  }, []);

  const serverNotes =
    typeof activity.metadata?.notes === "string"
      ? activity.metadata.notes
      : typeof activity.metadata?.description === "string"
        ? activity.metadata.description
        : "";
  const displayName = demoEdit?.name ?? activity.name;
  const notes = demoEdit?.notes ?? serverNotes;
  const hoverIndex = hover.index !== null && hover.index >= 0 && hover.index < columns.t.length ? hover.index : null;

  const canDownload = !isDemo && Boolean(activity.storage_path) && !activity.id.startsWith("demo-");
  const sourceLabel =
    activity.source === "strava_api" ? "Strava API" : isDemo ? "FIT · demo" : "FIT local";
  const metricLabel =
    MAP_METRIC_OPTIONS.find((option) => option.id === mapMetric)?.label ?? "Pendiente %";

  const handleSaveEdit = async (values: { name: string; notes: string }) => {
    if (isDemo) {
      setDemoEdit(values);
      setEditOpen(false);
      toast.success("Cambios aplicados en modo demo", {
        description: "No se guardan al recargar: configura DATABASE_URL para persistirlos.",
      });
      return;
    }

    const response = await fetch(`/api/activities/${activity.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      throw new Error(payload.error || `No se pudieron guardar los cambios (HTTP ${response.status}).`);
    }
    setEditOpen(false);
    toast.success("Actividad actualizada");
    router.refresh();
  };

  const handleRecalc = async () => {
    if (isDemo || recalcing) return;
    setRecalcing(true);
    try {
      const response = await fetch(`/api/activities/${activity.id}/recalculate`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `No se pudieron recalcular las métricas (HTTP ${response.status}).`);
      }
      toast.success("Métricas recalculadas con tus ajustes actuales");
      router.refresh();
    } catch (error) {
      toast.error("No se pudieron recalcular las métricas", {
        description: error instanceof Error ? error.message : "Inténtalo de nuevo.",
      });
    } finally {
      setRecalcing(false);
    }
  };

  const kpis: Array<{ label: string; value: React.ReactNode; sub?: string }> = [
    {
      label: "Distancia",
      value: formatDistance(activity.distance_m, units),
      sub: `${splits.length} ${splits.length === 1 ? "tramo" : "tramos"}`,
    },
    {
      label: "Tiempo en movimiento",
      value: formatClock(activity.moving_time_s),
      sub: `total ${formatClock(activity.elapsed_time_s)}`,
    },
    {
      label: "Ritmo medio",
      value: formatPace(activity.avg_pace_s_km, units, false) === "—" ? "—" : `${formatPaceValue(activity.avg_pace_s_km, units)} /${units}`,
      sub: "ritmo real",
    },
    {
      label: "GAP medio",
      value:
        formatPace(activity.avg_gap_s_km, units, false) === "—"
          ? "—"
          : `${formatPaceValue(activity.avg_gap_s_km, units)} /${units}`,
      sub: "equivalente en llano",
    },
    {
      label: "Desnivel",
      value: formatElevation(activity.elevation_gain_m, true),
      sub: `D− ${formatElevation(activity.elevation_loss_m)}`,
    },
    {
      label: "FC media",
      value: activity.avg_hr !== null ? `${Math.round(activity.avg_hr)} ppm` : "—",
      sub: activity.max_hr !== null ? `máx ${Math.round(activity.max_hr)} ppm` : undefined,
    },
    {
      label: "Cadencia media",
      value:
        activity.avg_cadence_spm !== null ? `${Math.round(activity.avg_cadence_spm)} spm` : "—",
      sub:
        activity.avg_stride_m !== null
          ? `zancada ${formatNumber(activity.avg_stride_m, 2)} m`
          : undefined,
    },
    {
      label: "Potencia media",
      value: activity.avg_power_w !== null ? `${Math.round(activity.avg_power_w)} W` : "—",
      sub: "potencia estimada",
    },
    {
      label: "Carga",
      value: `rTSS ${formatNumber(activity.rtss, 0)}`,
      sub: `TRIMP ${activity.trimp !== null ? formatNumber(activity.trimp, 0) : "—"}`,
    },
    {
      label: "Aerobic decoupling",
      value: formatPercent(activity.aerobic_decoupling_pct, 1),
      sub: "Pa:Hr en parte estable",
    },
  ];

  return (
    <div className="relative flex-1">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(900px_320px_at_18%_-10%,rgba(252,82,0,0.10),transparent_62%)]" />

      <div className="relative mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Migas de pan */}
        <nav aria-label="Migas de pan" className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            <ArrowLeft className="size-3.5" /> Panel
          </Link>
          <ChevronRight className="size-3 text-faint" />
          <span className="truncate text-muted-foreground">{sportLabel(activity.sport_type)}</span>
          <ChevronRight className="hidden size-3 text-faint sm:block" />
          <span className="hidden truncate text-faint sm:block">{displayName}</span>
        </nav>

        {/* Cabecera */}
        <div className="mt-3.5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">{sportLabel(activity.sport_type)}</Badge>
              <Badge variant={isDemo ? "warning" : "secondary"}>{sourceLabel}</Badge>
              <span className="font-mono text-[10.5px] tracking-wide text-muted-foreground">
                {formatDateMedium(activity.started_at)} · {formatTime(activity.started_at)} UTC
                {activity.timezone && activity.timezone !== "UTC" ? ` · ${activity.timezone}` : ""}
              </span>
            </div>
            <h1 className="mt-2.5 max-w-4xl text-[26px] leading-[1.12] font-semibold tracking-[-0.035em] break-words text-foreground sm:text-[32px]">
              {displayName}
            </h1>
            {isDemo && <p className="mt-1.5 text-[11px] text-warning">Actividad de demostración · datos sintéticos</p>}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="size-3.5" /> Editar
            </Button>
            {canDownload ? (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/activities/${activity.id}/fit`} download>
                  <Download className="size-3.5" /> FIT original
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled
                title={
                  isDemo
                    ? "Modo demo: no hay archivo original en Storage"
                    : activity.source === "strava_api"
                      ? "Las actividades de Strava API no tienen archivo FIT original"
                      : "No hay archivo FIT original disponible"
                }
              >
                <Download className="size-3.5" /> FIT original
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRecalc()}
              disabled={isDemo || recalcing}
              title={
                isDemo
                  ? "Modo demo: cambia los ajustes y recalcula con la base de datos configurada"
                  : "Recalcular métricas con los ajustes actuales (suavizado, FC máx, umbral…)"
              }
            >
              <RefreshCw className={cn("size-3.5", recalcing && "animate-spin")} />
              {recalcing ? "Recalculando…" : "Recalcular"}
            </Button>
          </div>
        </div>

        {/* Banda de KPIs */}
        <Card className="panel mt-5 overflow-hidden p-0">
          <div className="grid grid-cols-2 gap-px bg-surface-subtle sm:grid-cols-3 lg:grid-cols-5">
            {kpis.map((kpi) => (
              <KpiCell key={kpi.label} label={kpi.label} value={kpi.value} sub={kpi.sub} />
            ))}
          </div>
        </Card>

        {/* Contenido principal */}
        <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_356px]">
          <div className="min-w-0 space-y-5">
            {/* Mapa coloreado */}
            <Card className="panel overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 2xl:flex-row 2xl:items-center 2xl:justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <MapIcon className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-foreground">Mapa de ruta</p>
                    <p className="text-[10.5px] text-muted-foreground">
                      Coloreado por <span className="text-foreground/80">{metricLabel}</span> · arrastra
                      para mover, rueda para zoom
                    </p>
                  </div>
                </div>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Métrica para colorear la ruta"
                >
                  {MAP_METRIC_OPTIONS.map((option) => {
                    const active = option.id === mapMetric;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        title={option.label}
                        aria-pressed={active}
                        onClick={() => setMapMetric(option.id)}
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          active
                            ? "border-primary/50 bg-primary/15 text-primary shadow-none"
                            : "border-border bg-surface-subtle text-muted-foreground hover:border-border-strong hover:text-foreground",
                        )}
                      >
                        {option.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="relative h-[390px] sm:h-[460px]">
                <ActivityMap
                  key={activity.id}
                  lat={columns.lat}
                  lon={columns.lon}
                  grade={columns.grade}
                  vel={columns.vel}
                  gapPace={columns.gap_pace}
                  hr={columns.hr}
                  cad={columns.cad}
                  alt={columns.alt}
                  altSmooth={columns.alt_smooth}
                  pwr={columns.pwr}
                  metric={mapMetric}
                  hoverIndex={hoverIndex}
                  onHoverIndex={handleMapHover}
                />
                {hoverIndex !== null && <HoverReadout index={hoverIndex} columns={columns} />}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[10.5px] text-muted-foreground">
                <span>
                  Pasa el cursor sobre el mapa o la gráfica: el cursor y el punto se sincronizan en
                  ambos sentidos.
                </span>
                <span className="font-mono text-faint">
                  {columns.lat.filter((value) => value !== null).length} puntos GPS
                </span>
              </div>
            </Card>

            {/* Gráfica sincronizada */}
            <Card className="panel relative overflow-visible">
              <ChartInfo
                guide={CHART_GUIDES.activityProfile}
                className="absolute top-4 right-4 z-10"
              />
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pr-12 pb-0">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <Activity className="size-3.5" />
                  </span>
                  <div>
                    <CardTitle>Perfil sincronizado</CardTitle>
                    <CardDescription className="mt-0.5">
                      Elevación, ritmo y GAP, frecuencia cardíaca y cadencia a lo largo del recorrido
                    </CardDescription>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[10px] text-muted-foreground">
                  {[
                    { label: "Elevación", color: "var(--warning)" },
                    { label: "Ritmo", color: "var(--accent)" },
                    { label: "GAP", color: "var(--info)" },
                    { label: "FC", color: "var(--negative)" },
                    { label: "Cadencia", color: "var(--chart-5-color)" },
                  ].map((item) => (
                    <span key={item.label} className="inline-flex items-center gap-1.5">
                      <span
                        className="h-[2px] w-3.5 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}
                    </span>
                  ))}
                </div>
              </CardHeader>
              <CardContent className="px-1 pt-1 pb-2 sm:px-2">
                <SyncedProfileChart
                  columns={columns}
                  hover={hover}
                  onHoverChange={handleChartHover}
                />
              </CardContent>
            </Card>
          </div>

          {/* Columna lateral */}
          <aside className="flex min-w-0 flex-col gap-5">
            <ZonesCard zones={streams.zones} />
            <BestEffortsCard efforts={efforts} />
            <GradeDistributionCard buckets={gradeDistribution} />

            {notes.trim().length > 0 && (
              <Card className="border-border bg-surface-subtle">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                    <StickyNote className="size-3.5 text-primary" />
                    Notas
                  </div>
                  <p className="mt-2 text-[12.5px] leading-relaxed break-words whitespace-pre-wrap text-foreground/80">
                    {notes}
                  </p>
                </CardContent>
              </Card>
            )}

            <Card className="border-border bg-surface-subtle">
              <CardContent className="space-y-2 p-4 text-[11px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Origen</span>
                  <span className="text-foreground/80">{sourceLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Zona horaria</span>
                  <span className="font-mono text-[10.5px] text-foreground/80">
                    {activity.timezone ?? "No especificada"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">ID de actividad</span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground" title={activity.id}>
                    {activity.id}
                  </span>
                </div>
                {streams.splits_km && streams.splits_km.length > 0 && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Puntos del stream</span>
                    <span className="font-mono text-[10.5px] text-foreground/80">
                      {formatNumber(columns.t.length)}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>

        {/* Splits a ancho completo */}
        <div className="mt-5">
          <SplitsCard splits={splits} units={units} />
        </div>

        <p className="mt-5 text-center text-[10px] text-faint">
          OverPulse · métricas calculadas con modelo propio (GAP Minetti, splits y best efforts
          interpolados) · {isDemo ? "modo demo" : "datos privados de tu cuenta"}
        </p>
      </div>

      <EditActivityDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        initialName={displayName}
        initialNotes={notes}
        onSave={handleSaveEdit}
      />
    </div>
  );
}
