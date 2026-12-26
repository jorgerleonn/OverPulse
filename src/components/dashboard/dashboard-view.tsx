"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  Clock,
  Footprints,
  Mountain,
  Timer,
  TrendingUp,
  UploadCloud,
  Zap,
} from "lucide-react";
import { ChartInfo } from "@/components/charts/chart-info";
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
import { CHART_GUIDES } from "@/lib/chart-guides";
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

const CALENDAR_WEEKS = 52;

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
    <div className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] leading-tight font-medium tracking-[0.05em] text-muted-foreground uppercase">
          {label}
        </p>
        <Icon className="size-3.5 shrink-0 text-faint" />
      </div>
      <p className="font-numeric mt-2.5 flex items-baseline gap-1.5 text-foreground">
        <span className="text-[24px] leading-none font-semibold tracking-[-0.02em]">{value}</span>
        {unit ? <span className="text-[11px] font-normal text-muted-foreground">{unit}</span> : null}
      </p>
      <p className="mt-2 truncate text-[11px] text-muted-foreground">{sub ?? "\u00A0"}</p>
    </div>
  );
}

function EmptyChart({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex h-[300px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-surface-inset px-6 text-center">
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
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

  const formText =
    form.tone === "fresh"
      ? "text-positive"
      : form.tone === "load"
        ? "text-negative"
        : "text-warning";
  const formDot =
    form.tone === "fresh" ? "bg-positive" : form.tone === "load" ? "bg-negative" : "bg-warning";

  const hasPeriodActivities = filtered.length > 0;
  const volumeUnit = units === "mi" ? "mi" : "km";

  /* ------------------------- Estado sin historial ------------------------ */
  if (activities.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1400px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <PageHeader
          title="Panel de rendimiento"
          description="Tu historial de running convertido en volumen, carga y consistencia."
          actions={
            isDemo ? (
              <Badge variant="warning">Datos demo</Badge>
            ) : undefined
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
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-surface-subtle text-muted-foreground">
              <Footprints className="size-5" />
            </span>
            <h2 className="mt-4 text-lg font-semibold tracking-tight text-foreground">
              Todavía no hay actividades
            </h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
              Importa tus archivos <span className="font-mono text-foreground">.fit</span>,{" "}
              <span className="font-mono text-foreground">.fit.gz</span> o el ZIP oficial de Strava.
              En cuanto haya una actividad verás aquí tu volumen, forma y constancia.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/import">
                  <UploadCloud className="size-4" /> Importar actividades
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/settings">Revisar ajustes</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  /* ------------------------------- Render -------------------------------- */
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
      <PageHeader
        title="Panel de rendimiento"
        description="Volumen, carga y forma de tu running. Cambia el periodo para analizar cualquier tramo de tu historial."
        actions={
          <>
            {isDemo && <Badge variant="warning">Datos demo</Badge>}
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

      {/* Selector de periodo compacto */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card p-1"
          role="group"
          aria-label="Seleccionar periodo"
        >
          <CalendarDays className="mr-1 ml-1.5 size-3.5 text-muted-foreground" />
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
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  active
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                )}
              >
                {option.shortLabel}
              </button>
            );
          })}
        </div>

        {period === "custom" ? (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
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
              className="h-8 w-[136px] text-[11px]"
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
              className="h-8 w-[136px] text-[11px]"
            />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {periodLabel} · <span className="font-numeric text-foreground">{summary.count}</span>{" "}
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
        <div className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] leading-tight font-medium tracking-[0.05em] text-muted-foreground uppercase">
              Forma actual
            </p>
            <TrendingUp className="size-3.5 shrink-0 text-faint" />
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            <div>
              <p className="font-mono text-[8.5px] tracking-wide text-muted-foreground">CTL</p>
              <p className="font-numeric text-[15px] leading-tight font-semibold text-foreground">
                {formatNumber(ctlNow, 1)}
              </p>
            </div>
            <div>
              <p className="font-mono text-[8.5px] tracking-wide text-muted-foreground">ATL</p>
              <p className="font-numeric text-[15px] leading-tight font-semibold text-foreground">
                {formatNumber(atlNow, 1)}
              </p>
            </div>
            <div>
              <p className="font-mono text-[8.5px] tracking-wide text-muted-foreground">TSB</p>
              <p
                className={cn(
                  "font-numeric text-[15px] leading-tight font-semibold",
                  tsbNow >= 0 ? "text-positive" : "text-negative",
                )}
              >
                {signed(tsbNow, 1)}
              </p>
            </div>
          </div>
          <p className="mt-2 flex items-center gap-1.5 truncate text-[11px]">
            <span className={cn("size-1.5 shrink-0 rounded-full", formDot)} />
            <span className={cn("font-medium", formText)}>{form.label}</span>
            <span className="truncate text-muted-foreground">
              · {latestFitness ? "hoy" : "sin carga registrada"}
            </span>
          </p>
        </div>
      </div>

      {/* Gráficas principales */}
      <div className="mt-5 grid items-stretch gap-4 xl:grid-cols-2">
        {/* Volumen */}
        <Card className="panel relative flex flex-col overflow-visible">
          <ChartInfo guide={CHART_GUIDES.volume} className="absolute top-4 right-4 z-10" />
          <CardHeader className="pb-0 pr-12">
            <CardTitle>Volumen de entrenamiento</CardTitle>
            <CardDescription>
              Kilómetros y desnivel positivo por {volumeMode === "week" ? "semana" : "mes"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col pt-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px] bg-primary" />
                  Distancia ({volumeUnit})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-info" />
                  Desnivel + (m)
                </span>
              </div>
              <div
                className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5"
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
                      "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                      volumeMode === option.id
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            {!hasPeriodActivities || volumeBuckets.length === 0 ? (
              <EmptyChart
                title={`Sin volumen en ${periodLabel.toLowerCase()}`}
                description="Elige otro periodo o importa nuevas actividades."
              />
            ) : (
              <div className="h-[300px] w-full">
                <VolumeChart buckets={volumeBuckets} />
              </div>
            )}
            <p className="mt-1 text-[10px] text-faint">
              {volumeMode === "week" ? "Semana natural (lun–dom)" : "Mes natural"}
            </p>
          </CardContent>
        </Card>

        {/* Forma */}
        <Card className="panel relative flex flex-col overflow-visible">
          <ChartInfo guide={CHART_GUIDES.fitness} className="absolute top-4 right-4 z-10" />
          <CardHeader className="pb-0 pr-12">
            <CardTitle>Forma y carga</CardTitle>
            <CardDescription>
              Fitness (CTL 42d), fatiga (ATL 7d) y forma (TSB) en el periodo
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col pt-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-primary" /> CTL
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[2px] w-3.5 rounded-full bg-warning" /> ATL
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-[2px] bg-positive/60" /> TSB +
                  <span className="ml-1 size-2 rounded-[2px] bg-negative/60" /> TSB −
                </span>
              </div>
              <span className="text-[10px] text-faint">TSB = CTL − ATL</span>
            </div>
            {fitnessWindow.length === 0 ? (
              <EmptyChart
                title={
                  fitnessAll.length === 0
                    ? "Aún no hay carga registrada"
                    : "Sin serie de forma en este periodo"
                }
                description="La curva aparece cuando hay actividades con rTSS en el rango."
              />
            ) : (
              <div className="h-[300px] w-full">
                <FitnessChart points={fitnessWindow} />
              </div>
            )}
            <p className="mt-1 text-[10px] text-faint">Carga diaria = rTSS del día</p>
          </CardContent>
        </Card>
      </div>

      {/* Consistencia · 52 semanas, ancho completo */}
      <Card className="panel relative mt-5 overflow-visible">
        <ChartInfo guide={CHART_GUIDES.consistency} className="absolute top-4 right-4 z-10" />
        <CardHeader className="flex flex-col gap-3 pb-0 pr-12 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <CardTitle>Consistencia</CardTitle>
            <CardDescription>
              Últimas {CALENDAR_WEEKS} semanas · kilómetros por día · la intensidad sigue el color
              de acento
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
            {[
              {
                label: "Días activos",
                value: `${consistency.activeDays}`,
                suffix: `/ ${CALENDAR_WEEKS * 7}`,
              },
              {
                label: "Racha actual",
                value: `${consistency.currentStreak}`,
                suffix: consistency.currentStreak === 1 ? "día" : "días",
              },
              {
                label: "Mejor racha",
                value: `${consistency.longestStreak}`,
                suffix: consistency.longestStreak === 1 ? "día" : "días",
              },
              { label: "Kilómetros", value: formatNumber(consistency.totalKm, 0), suffix: "km" },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-[10px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
                  {item.label}
                </p>
                <p className="font-numeric mt-1 text-[16px] leading-none font-semibold text-foreground">
                  {item.value}
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    {item.suffix}
                  </span>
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
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <CalendarLegend />
            <p className="text-[10.5px] text-muted-foreground">
              {consistency.activities} actividades en las últimas {CALENDAR_WEEKS} semanas · la
              ventana avanza sola cada semana
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Actividades recientes */}
      <Card className="panel mt-5 overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
          <div>
            <CardTitle>Actividades del periodo</CardTitle>
            <CardDescription className="mt-0.5">
              Filtra por nombre o deporte y pulsa una fila para abrir su detalle
            </CardDescription>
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

      <p className="mt-6 text-center text-[10.5px] text-faint">
        CTL/ATL/TSB calculados con EWMA de 42 y 7 días sobre rTSS estimado con GAP.
      </p>
    </div>
  );
}
