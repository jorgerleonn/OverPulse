"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Clock,
  Footprints,
  History,
  Mountain,
  Timer,
  TrendingUp,
  UploadCloud,
  Zap,
} from "lucide-react";
import { ActivityCalendar, CalendarLegend } from "@/components/charts/activity-calendar";
import { FitnessChart, VolumeChart } from "@/components/dashboard/dashboard-charts";
import { RecentActivitiesTable } from "@/components/dashboard/recent-activities";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { addUtcDays } from "@/lib/analytics/math";
import { computeFitnessSeries, formLabel } from "@/lib/analytics/load";
import type { ActivityRecord, Units } from "@/lib/analytics/types";
import type { HrZonePercents } from "@/lib/analytics/zones";
import {
  buildCalendarDayMap,
  buildVolumeBuckets,
  calendarStats,
  calendarWindow,
  filterActivitiesByPeriod,
  PERIOD_OPTIONS,
  resolvePeriod,
  summarizeActivities,
  type PeriodId,
  type VolumeMode,
} from "@/lib/dashboard";
import {
  formatClock,
  formatDistanceValue,
  formatNumber,
  formatPaceValue,
  utcDateKey,
} from "@/lib/format";
import { cn } from "@/lib/utils";

interface DashboardViewProps {
  activities: ActivityRecord[];
  units: Units;
  isDemo: boolean;
  nowIso: string;
  loadError?: string | null;
  hrZonePercentsByActivity?: Record<string, HrZonePercents>;
}

const CALENDAR_WEEKS = 26;

function signed(value: number, digits = 1): string {
  const rounded = Math.abs(value) < 0.05 * 10 ** -digits ? 0 : value;
  return `${rounded > 0 ? "+" : ""}${formatNumber(rounded, digits)}`;
}

function KpiCard({
  icon: Icon,
  label,
  value,
  unit,
  sub,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
}) {
  return (
    <div className="group relative overflow-hidden rounded-xl border border-white/[0.07] bg-[linear-gradient(180deg,rgba(255,255,255,0.03),rgba(255,255,255,0)_42%),#0c1118] p-4 shadow-[0_16px_44px_-32px_rgba(0,0,0,0.95)]">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] tracking-[0.16em] text-slate-500 uppercase">{label}</p>
        <Icon className="size-3.5 shrink-0 text-slate-600 transition-colors group-hover:text-primary/80" />
      </div>
      <p className="font-numeric mt-2.5 flex items-baseline gap-1.5 text-white">
        <span className="text-[25px] leading-none font-semibold tracking-[-0.03em]">{value}</span>
        {unit ? <span className="text-[11px] font-normal text-slate-500">{unit}</span> : null}
      </p>
      <p className="mt-2 truncate text-[11px] text-slate-500">{sub ?? "\u00A0"}</p>
    </div>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[300px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-6 text-center">
      {children}
    </div>
  );
}

export function DashboardView({
  activities,
  units,
  isDemo,
  nowIso,
  loadError,
  hrZonePercentsByActivity = {},
}: DashboardViewProps) {
  const todayKey = utcDateKey(nowIso);
  const [period, setPeriod] = React.useState<PeriodId>("12w");
  const [customFrom, setCustomFrom] = React.useState(() => addUtcDays(utcDateKey(nowIso), -29));
  const [customTo, setCustomTo] = React.useState(todayKey);
  const [volumeMode, setVolumeMode] = React.useState<VolumeMode>("week");

  const range = React.useMemo(
    () => resolvePeriod(period, nowIso, customFrom, customTo),
    [period, nowIso, customFrom, customTo],
  );

  const filtered = React.useMemo(
    () => filterActivitiesByPeriod(activities, range),
    [activities, range],
  );
  const summary = React.useMemo(() => summarizeActivities(filtered), [filtered]);

  /* ------------------------------ Volumen ------------------------------- */
  const earliestFilteredKey = React.useMemo(() => {
    let earliest: string | null = null;
    for (const activity of filtered) {
      const key = utcDateKey(activity.started_at);
      if (!earliest || key < earliest) earliest = key;
    }
    return earliest;
  }, [filtered]);

  const chartStartKey = range.startKey ?? earliestFilteredKey ?? todayKey;
  const chartEndKey = range.endKey;

  const volumeBuckets = React.useMemo(
    () =>
      filtered.length === 0
        ? []
        : buildVolumeBuckets(filtered, volumeMode, chartStartKey, chartEndKey),
    [filtered, volumeMode, chartStartKey, chartEndKey],
  );

  /* ------------------------------- Forma -------------------------------- */
  const dailyLoads = React.useMemo(
    () =>
      activities
        .filter((activity) => (activity.rtss ?? 0) > 0)
        .map((activity) => ({ date: utcDateKey(activity.started_at), load: activity.rtss ?? 0 })),
    [activities],
  );

  const fitnessAll = React.useMemo(
    () => computeFitnessSeries(dailyLoads, { endDate: todayKey }),
    [dailyLoads, todayKey],
  );

  const fitnessWindow = React.useMemo(() => {
    if (fitnessAll.length === 0) return [];
    const from = range.startKey ?? fitnessAll[0].date;
    const to = range.endKey;
    return fitnessAll.filter((point) => point.date >= from && point.date <= to);
  }, [fitnessAll, range.startKey, range.endKey]);

  const latestFitness = fitnessAll.length > 0 ? fitnessAll[fitnessAll.length - 1] : null;
  const ctlNow = latestFitness?.ctl ?? 0;
  const atlNow = latestFitness?.atl ?? 0;
  const tsbNow = latestFitness?.tsb ?? 0;
  const form = formLabel(tsbNow);

  /* ----------------------------- Constancia ----------------------------- */
  const calendarRange = React.useMemo(
    () => calendarWindow(todayKey, CALENDAR_WEEKS),
    [todayKey],
  );
  const calendarDayMap = React.useMemo(() => buildCalendarDayMap(activities), [activities]);
  const consistency = React.useMemo(
    () => calendarStats(calendarDayMap, calendarRange.startKey, calendarRange.endKey),
    [calendarDayMap, calendarRange],
  );

  const periodLabel =
    PERIOD_OPTIONS.find((option) => option.id === period)?.label ?? "Periodo";

  /* ------------------------- Estado sin historial ------------------------ */
  if (activities.length === 0) {
    return (
      <div className="relative flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[360px] bg-[radial-gradient(900px_300px_at_18%_-12%,rgba(252,82,0,0.12),transparent_62%)]" />
        <div className="relative mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <PageHeader
            eyebrow="Telemetría"
            title="Panel de rendimiento"
            description="Tu historial de running, convertido en carga, forma y consistencia."
            actions={
              <>
                {isDemo && <Badge variant="warning">Datos demo</Badge>}
                <Button asChild>
                  <Link href="/import">
                    <UploadCloud className="size-4" /> Importar actividades
                  </Link>
                </Button>
              </>
            }
          />
          {loadError && (
            <Alert variant="destructive" className="mt-5">
              <AlertTriangle />
              <div>
                <AlertTitle>No se pudieron cargar las actividades</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
              </div>
            </Alert>
          )}
          <Card className="panel mt-5">
            <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <span className="flex size-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#1a2330] to-[#0c1118] text-primary shadow-[0_24px_50px_-24px_rgba(0,0,0,0.95)]">
                <Footprints className="size-7" />
              </span>
              <h2 className="mt-5 text-xl font-semibold tracking-tight text-white">
                Tu laboratorio aún no tiene actividades
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                Importa tus archivos <span className="font-mono text-slate-300">.fit</span>,{" "}
                <span className="font-mono text-slate-300">.fit.gz</span> o el ZIP oficial de
                Strava. En cuanto haya una actividad verás aquí tu volumen, forma y constancia.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button asChild size="lg">
                  <Link href="/import">
                    <UploadCloud className="size-4" /> Ir a importar <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/settings">Revisar ajustes de zonas</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  /* ------------------------------- Render -------------------------------- */
  const formText =
    form.tone === "fresh"
      ? "text-emerald-300"
      : form.tone === "load"
        ? "text-red-300"
        : "text-amber-200";
  const formDot =
    form.tone === "fresh"
      ? "bg-emerald-400"
      : form.tone === "load"
        ? "bg-red-400"
        : "bg-amber-300";

  const hasPeriodActivities = filtered.length > 0;
  const volumeUnit = units === "mi" ? "mi" : "km";

  return (
    <div className="relative flex-1">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(900px_320px_at_18%_-12%,rgba(252,82,0,0.11),transparent_62%),radial-gradient(760px_280px_at_96%_-8%,rgba(34,211,238,0.06),transparent_60%)]" />
      <div className="relative mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <PageHeader
          eyebrow="Telemetría"
          title="Panel de rendimiento"
          description="Volumen, carga y forma de tu running. Cambia el periodo para analizar cualquier tramo de tu historial."
          actions={
            <>
              {isDemo && <Badge variant="warning">Datos demo</Badge>}
              <Button asChild variant="outline" size="sm">
                <Link href="/heatmap">Mapa de calor</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/import">
                  <UploadCloud className="size-3.5" /> Importar
                </Link>
              </Button>
            </>
          }
        />

        {loadError && (
          <Alert variant="destructive" className="mt-5">
            <AlertTriangle />
            <div>
              <AlertTitle>No se pudieron cargar las actividades</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </Alert>
        )}

        {/* Selector de periodo */}
        <div className="panel mt-5 flex flex-col gap-3 rounded-xl px-3.5 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-1.5 font-mono text-[9px] tracking-[0.18em] text-slate-500 uppercase">
              <CalendarDays className="size-3.5 text-primary/80" /> Periodo
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Seleccionar periodo">
              {PERIOD_OPTIONS.map((option) => {
                const active = option.id === period;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    title={option.label}
                    onClick={() => setPeriod(option.id)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "border-primary/50 bg-primary/15 text-[#ffb38a] shadow-[0_0_20px_-8px_rgba(252,82,0,0.8)]"
                        : "border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/15 hover:text-slate-200",
                    )}
                  >
                    {option.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {period === "custom" ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <label className="sr-only" htmlFor="period-from">
                Desde
              </label>
              <Input
                id="period-from"
                type="date"
                value={customFrom}
                min="2000-01-01"
                max={todayKey}
                onChange={(event) => setCustomFrom(event.target.value)}
                className="h-8 w-[138px] text-[11px]"
              />
              <span>→</span>
              <label className="sr-only" htmlFor="period-to">
                Hasta
              </label>
              <Input
                id="period-to"
                type="date"
                value={customTo}
                min="2000-01-01"
                max={todayKey}
                onChange={(event) => setCustomTo(event.target.value)}
                className="h-8 w-[138px] text-[11px]"
              />
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              {periodLabel}
              <span className="text-slate-700"> · </span>
              <span className="font-numeric text-slate-400">{summary.count}</span>{" "}
              {summary.count === 1 ? "actividad" : "actividades"}
            </p>
          )}
        </div>

        {/* KPIs */}
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard
            icon={Footprints}
            label="Volumen"
            value={formatDistanceValue(summary.distanceM, units, 1)}
            unit={volumeUnit}
            sub={`${summary.count} act. · media ${formatDistanceValue(summary.avgDistanceM, units, 1)} ${volumeUnit}`}
          />
          <KpiCard
            icon={Clock}
            label="Tiempo en movimiento"
            value={formatClock(summary.movingTimeS)}
            sub={
              summary.avgDurationS !== null
                ? `media ${formatClock(summary.avgDurationS)} por sesión`
                : "sin sesiones"
            }
          />
          <KpiCard
            icon={Mountain}
            label="Desnivel positivo"
            value={formatNumber(Math.round(summary.elevationGainM))}
            unit="m"
            sub={
              summary.elevationPerKm !== null
                ? `${formatNumber(summary.elevationPerKm, 1)} m/km · D− ${formatNumber(Math.round(summary.elevationLossM))} m`
                : "D− 0 m"
            }
          />
          <KpiCard
            icon={Timer}
            label="Ritmo medio"
            value={formatPaceValue(summary.avgPaceSPerKm, units)}
            unit={`/${units}`}
            sub={`GAP ${formatPaceValue(summary.avgGapSPerKm, units)} /${units}`}
          />
          <KpiCard
            icon={Zap}
            label="Carga del periodo"
            value={formatNumber(Math.round(summary.totalRtss))}
            unit="rTSS"
            sub={`TRIMP ${formatNumber(Math.round(summary.totalTrimp))}`}
          />

          {/* Forma actual: CTL · ATL · TSB */}
          <div className="group relative overflow-hidden rounded-xl border border-cyan-400/15 bg-[linear-gradient(135deg,rgba(34,211,238,0.075),rgba(252,82,0,0.045)_55%,rgba(255,255,255,0.015)),#0c1118] p-4 shadow-[0_16px_44px_-32px_rgba(0,0,0,0.95)]">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[9px] tracking-[0.16em] text-cyan-200/70 uppercase">
                Forma actual
              </p>
              <TrendingUp className="size-3.5 shrink-0 text-cyan-300/70" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <div>
                <p className="font-mono text-[8px] tracking-wider text-slate-500">CTL</p>
                <p className="font-numeric text-[16px] leading-tight font-semibold text-cyan-300">
                  {formatNumber(ctlNow, 1)}
                </p>
              </div>
              <div>
                <p className="font-mono text-[8px] tracking-wider text-slate-500">ATL</p>
                <p className="font-numeric text-[16px] leading-tight font-semibold text-orange-300">
                  {formatNumber(atlNow, 1)}
                </p>
              </div>
              <div>
                <p className="font-mono text-[8px] tracking-wider text-slate-500">TSB</p>
                <p
                  className={cn(
                    "font-numeric text-[16px] leading-tight font-semibold",
                    tsbNow >= 0 ? "text-emerald-300" : "text-red-300",
                  )}
                >
                  {signed(tsbNow, 1)}
                </p>
              </div>
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 truncate text-[11px]">
              <span className={cn("size-1.5 shrink-0 rounded-full", formDot)} />
              <span className={cn("font-medium", formText)}>{form.label}</span>
              <span className="truncate text-slate-500">
                · {latestFitness ? "hoy" : "sin carga registrada"}
              </span>
            </p>
          </div>
        </div>

        {/* Gráficas principales */}
        <div className="mt-5 grid items-stretch gap-5 xl:grid-cols-2">
          {/* Volumen */}
          <Card className="panel flex flex-col overflow-hidden">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                  <BarChart3 className="size-3.5" />
                </span>
                <div>
                  <CardTitle>Volumen de entrenamiento</CardTitle>
                  <CardDescription className="mt-0.5">
                    Kilómetros y desnivel positivo por {volumeMode === "week" ? "semana" : "mes"}
                  </CardDescription>
                </div>
              </div>
              <div
                className="inline-flex rounded-lg border border-white/[0.07] bg-black/20 p-0.5"
                role="group"
                aria-label="Agrupación del volumen"
              >
                {(
                  [
                    { id: "week", label: "Semanal" },
                    { id: "month", label: "Mensual" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={volumeMode === option.id}
                    onClick={() => setVolumeMode(option.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[10.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      volumeMode === option.id
                        ? "bg-primary/20 text-[#ffb38a]"
                        : "text-slate-500 hover:text-slate-200",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col pt-3">
              <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px] bg-gradient-to-t from-[#fc5200]/40 to-[#ff8a4c]" />
                  Distancia ({volumeUnit})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-[#22d3ee]" />
                  Desnivel + (m)
                </span>
                <span className="ml-auto font-mono text-[9.5px] text-slate-600">
                  {volumeMode === "week" ? "Semana natural (lun–dom)" : "Mes natural"}
                </span>
              </div>
              {!hasPeriodActivities || volumeBuckets.length === 0 ? (
                <EmptyCard>
                  <p className="text-[13px] font-medium text-slate-300">
                    Sin volumen en {periodLabel.toLowerCase()}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Elige otro periodo o importa nuevas actividades.
                  </p>
                </EmptyCard>
              ) : (
                <div className="h-[300px] w-full">
                  <VolumeChart buckets={volumeBuckets} />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Forma */}
          <Card className="panel flex flex-col overflow-hidden">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-cyan-400/20 bg-cyan-400/[0.07] text-cyan-300">
                  <TrendingUp className="size-3.5" />
                </span>
                <div>
                  <CardTitle>Forma y carga</CardTitle>
                  <CardDescription className="mt-0.5">
                    Fitness (CTL 42d), fatiga (ATL 7d) y forma (TSB) en el periodo
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-[#22d3ee]" /> CTL
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-[#fb923c]" /> ATL
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-[2px] bg-emerald-400/60" /> TSB +
                  <span className="size-2 rounded-[2px] bg-red-400/60" /> TSB −
                </span>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col pt-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Carga diaria = rTSS del día</span>
                <span className="font-mono text-[9.5px] text-slate-600">
                  TSB = CTL − ATL
                </span>
              </div>
              {fitnessWindow.length === 0 ? (
                <EmptyCard>
                  <p className="text-[13px] font-medium text-slate-300">
                    {fitnessAll.length === 0
                      ? "Aún no hay carga registrada"
                      : "Sin serie de forma en este periodo"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    La curva aparece cuando hay actividades con rTSS en el rango.
                  </p>
                </EmptyCard>
              ) : (
                <div className="h-[300px] w-full">
                  <FitnessChart points={fitnessWindow} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Constancia */}
        <Card className="panel mt-5 overflow-hidden">
          <CardHeader className="flex flex-col gap-3 pb-0 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                <CalendarDays className="size-3.5" />
              </span>
              <div>
                <CardTitle>Constancia</CardTitle>
                <CardDescription className="mt-0.5">
                  Últimas {CALENDAR_WEEKS} semanas · kilómetros por día · intensidad del naranja
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {[
                { label: "Días activos", value: `${consistency.activeDays}`, suffix: `/ ${CALENDAR_WEEKS * 7}` },
                { label: "Racha actual", value: `${consistency.currentStreak}`, suffix: consistency.currentStreak === 1 ? "día" : "días" },
                { label: "Mejor racha", value: `${consistency.longestStreak}`, suffix: consistency.longestStreak === 1 ? "día" : "días" },
                { label: "Kilómetros", value: formatNumber(consistency.totalKm, 0), suffix: "km" },
              ].map((item) => (
                <div key={item.label}>
                  <p className="font-mono text-[8.5px] tracking-[0.14em] text-slate-500 uppercase">
                    {item.label}
                  </p>
                  <p className="font-numeric mt-0.5 text-[15px] leading-none font-semibold text-white">
                    {item.value}
                    <span className="ml-1 text-[10px] font-normal text-slate-500">{item.suffix}</span>
                  </p>
                </div>
              ))}
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <ActivityCalendar
              activities={activities}
              endKey={calendarRange.endKey}
              weeks={CALENDAR_WEEKS}
              className="mask-fade-x"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <CalendarLegend />
              <p className="text-[10px] text-slate-600">
                {consistency.activities} actividades en las últimas {CALENDAR_WEEKS} semanas
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Actividades recientes */}
        <Card className="panel mt-5 overflow-hidden">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                <History className="size-3.5" />
              </span>
              <div>
                <CardTitle>Actividades del periodo</CardTitle>
                <CardDescription className="mt-0.5">
                  Filtra por nombre o deporte y pulsa una fila para abrir su telemetría
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline">{periodLabel}</Badge>
          </CardHeader>
          <CardContent className="pt-4">
            <RecentActivitiesTable
              activities={filtered}
              units={units}
              hrZonePercentsByActivity={hrZonePercentsByActivity}
            />
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-[10px] text-slate-700">
          OverPulse · CTL/ATL/TSB calculados con Banister simplificado (EWMA 42/7 días) sobre rTSS
          estimado con GAP
        </p>
      </div>
    </div>
  );
}
