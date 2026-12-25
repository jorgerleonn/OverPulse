"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Flame,
  HeartPulse,
  TrendingDown,
  TrendingUp,
  Trophy,
  UploadCloud,
} from "lucide-react";
import {
  BestEffortProgressionChart,
  EfficiencyChart,
  type BestEffortAttempt,
  type EfficiencyPoint,
} from "@/components/analytics/progression-charts";
import { ActivityCalendar, CalendarLegend } from "@/components/charts/activity-calendar";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { BEST_EFFORT_DEFINITIONS } from "@/lib/analytics/best-efforts";
import type { ActivityRecord, BestEffort, BestEffortKey, Units } from "@/lib/analytics/types";
import {
  buildCalendarDayMap,
  calendarStats,
  calendarWindow,
  summarizeActivities,
  type PeriodSummary,
} from "@/lib/dashboard";
import {
  formatClock,
  formatDateShort,
  formatDistance,
  formatElevation,
  formatNumber,
  formatPace,
  formatPaceValue,
  utcDateKey,
} from "@/lib/format";
import { cn } from "@/lib/utils";

export interface AnalyticsItem {
  activity: ActivityRecord;
  bestEfforts: BestEffort[];
}

interface AnalyticsViewProps {
  items: AnalyticsItem[];
  units: Units;
  isDemo: boolean;
  nowIso: string;
  loadError?: string | null;
}

interface RecordRow {
  key: BestEffortKey;
  label: string;
  distanceM: number;
  attempts: number;
  best: {
    durationS: number;
    paceSPerKm: number;
    date: string;
    activityId: string;
    activityName: string;
  } | null;
  secondDurationS: number | null;
}

type SummaryMode = "month" | "year";

interface PeriodRow {
  key: string;
  label: string;
  summary: PeriodSummary;
}

const CONSISTENCY_WEEKS = 52;

function pickInitialKey(rows: RecordRow[]): BestEffortKey {
  const preferred: BestEffortKey[] = ["5k", "10k", "half", "1k", "1mi", "marathon", "400m"];
  for (const key of preferred) {
    if (rows.some((row) => row.key === key && row.attempts > 0)) return key;
  }
  return rows.find((row) => row.attempts > 0)?.key ?? "5k";
}

function periodLabel(key: string, mode: SummaryMode): string {
  if (mode === "year") return key;
  const [year, month] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, 1));
  const months = [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic",
  ];
  return `${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function MiniPanelHeader({
  icon: Icon,
  title,
  description,
  right,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
          <Icon className="size-3.5" />
        </span>
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription className="mt-0.5">{description}</CardDescription> : null}
        </div>
      </div>
      {right}
    </CardHeader>
  );
}

function EmptyBlock({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex h-[260px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-6 text-center">
      <p className="text-[13px] font-medium text-slate-300">{title}</p>
      <p className="max-w-sm text-[11px] leading-relaxed text-slate-500">{description}</p>
    </div>
  );
}

export function AnalyticsView({
  items,
  units,
  isDemo,
  nowIso,
  loadError,
}: AnalyticsViewProps) {
  const todayKey = utcDateKey(nowIso);
  const [summaryMode, setSummaryMode] = React.useState<SummaryMode>("month");

  /* ----------------------------- Récords PR ----------------------------- */
  const recordRows = React.useMemo<RecordRow[]>(() => {
    return BEST_EFFORT_DEFINITIONS.map((definition) => {
      const attempts: Array<{
        effort: BestEffort;
        activity: ActivityRecord;
      }> = [];

      for (const item of items) {
        const effort = item.bestEfforts?.find((entry) => entry.key === definition.key);
        if (effort) attempts.push({ effort, activity: item.activity });
      }
      attempts.sort((a, b) => a.effort.durationS - b.effort.durationS);

      const best = attempts[0];
      return {
        key: definition.key,
        label: definition.label,
        distanceM: definition.distanceM,
        attempts: attempts.length,
        best: best
          ? {
              durationS: best.effort.durationS,
              paceSPerKm: best.effort.paceSPerKm,
              date: best.activity.started_at,
              activityId: best.activity.id,
              activityName: best.activity.name,
            }
          : null,
        secondDurationS: attempts[1]?.effort.durationS ?? null,
      };
    });
  }, [items]);

  const recordsWithData = recordRows.filter((row) => row.attempts > 0).length;
  const [selectedKey, setSelectedKey] = React.useState<BestEffortKey>(() =>
    pickInitialKey(recordRows),
  );

  const attemptsForSelected = React.useMemo<BestEffortAttempt[]>(() => {
    const attempts: BestEffortAttempt[] = [];
    for (const item of items) {
      const effort = item.bestEfforts?.find((entry) => entry.key === selectedKey);
      if (!effort) continue;
      attempts.push({
        date: item.activity.started_at,
        durationS: effort.durationS,
        activityName: item.activity.name,
        activityId: item.activity.id,
      });
    }
    attempts.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return attempts;
  }, [items, selectedKey]);

  const selectedRecord = recordRows.find((row) => row.key === selectedKey) ?? null;

  /* ------------------------- Eficiencia (EF) ---------------------------- */
  const efficiencyPoints = React.useMemo<EfficiencyPoint[]>(() => {
    const points: EfficiencyPoint[] = [];
    for (const item of items) {
      const activity = item.activity;
      if (!activity.sport_type.includes("run")) continue;
      if (
        activity.avg_gap_s_km === null ||
        activity.avg_gap_s_km <= 0 ||
        activity.avg_hr === null ||
        activity.avg_hr <= 0 ||
        activity.moving_time_s <= 0
      ) {
        continue;
      }
      const gapSpeedMetersPerMinute = 60_000 / activity.avg_gap_s_km;
      const ef = gapSpeedMetersPerMinute / activity.avg_hr;
      if (!Number.isFinite(ef) || ef <= 0) continue;
      points.push({
        date: activity.started_at,
        ef: Math.round(ef * 1000) / 1000,
        paceSPerKm: activity.avg_pace_s_km ?? activity.avg_gap_s_km,
        hr: activity.avg_hr,
        activityName: activity.name,
        activityId: activity.id,
      });
    }
    points.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return points;
  }, [items]);

  const efficiencyStats = React.useMemo(() => {
    const n = efficiencyPoints.length;
    if (n === 0) return null;
    const latest = efficiencyPoints[n - 1];
    let best = efficiencyPoints[0];
    for (const point of efficiencyPoints) if (point.ef > best.ef) best = point;

    let changePct: number | null = null;
    if (n >= 2) {
      const mid = Math.floor(n / 2);
      const first = efficiencyPoints.slice(0, mid);
      const second = efficiencyPoints.slice(mid);
      if (first.length > 0 && second.length > 0) {
        const firstAvg = first.reduce((sum, point) => sum + point.ef, 0) / first.length;
        const secondAvg = second.reduce((sum, point) => sum + point.ef, 0) / second.length;
        if (firstAvg > 0) changePct = ((secondAvg - firstAvg) / firstAvg) * 100;
      }
    }
    return { latest, best, changePct, count: n };
  }, [efficiencyPoints]);

  /* ------------------------ Resumen mensual/anual ----------------------- */
  const summaryRows = React.useMemo<PeriodRow[]>(() => {
    const grouped = new Map<string, ActivityRecord[]>();
    for (const item of items) {
      const date = new Date(item.activity.started_at);
      if (!Number.isFinite(date.getTime())) continue;
      const key =
        summaryMode === "month"
          ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
          : String(date.getUTCFullYear());
      const bucket = grouped.get(key);
      if (bucket) bucket.push(item.activity);
      else grouped.set(key, [item.activity]);
    }
    return Array.from(grouped.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([key, activities]) => ({
        key,
        label: periodLabel(key, summaryMode),
        summary: summarizeActivities(activities),
      }));
  }, [items, summaryMode]);

  /* --------------------------- Constancia ------------------------------- */
  const calendarRange = React.useMemo(
    () => calendarWindow(todayKey, CONSISTENCY_WEEKS),
    [todayKey],
  );
  const calendarDayMap = React.useMemo(
    () => buildCalendarDayMap(items.map((item) => item.activity)),
    [items],
  );
  const consistency = React.useMemo(
    () => calendarStats(calendarDayMap, calendarRange.startKey, calendarRange.endKey),
    [calendarDayMap, calendarRange],
  );

  /* ----------------------------- Render --------------------------------- */
  if (items.length === 0) {
    return (
      <div className="relative flex-1">
        <div className="relative mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <PageHeader
            eyebrow="Progreso"
            title="Récords y evolución"
            description="Best efforts históricos, eficiencia velocidad-FC, resumen mensual/anual y constancia."
            actions={
              <Button asChild>
                <Link href="/import">
                  <UploadCloud className="size-4" /> Importar actividades
                </Link>
              </Button>
            }
          />
          {loadError && (
            <Alert variant="destructive" className="mt-5">
              <AlertTriangle />
              <div>
                <AlertTitle>No se pudieron cargar los datos de progreso</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
              </div>
            </Alert>
          )}
          <Card className="panel mt-5">
            <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <span className="flex size-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#1a2330] to-[#0c1118] text-primary">
                <Trophy className="size-7" />
              </span>
              <h2 className="mt-5 text-xl font-semibold tracking-tight text-white">
                Aún no hay marcas que perseguir
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                Cuando importes tus primeras actividades calcularemos tus best efforts de 400 m a
                maratón, tu eficiencia velocidad-FC y tu constancia semanal.
              </p>
              <Button asChild size="lg" className="mt-6">
                <Link href="/import">
                  <UploadCloud className="size-4" /> Importar actividades{" "}
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(900px_320px_at_18%_-12%,rgba(252,82,0,0.10),transparent_62%),radial-gradient(760px_280px_at_96%_-8%,rgba(34,211,238,0.055),transparent_60%)]" />
      <div className="relative mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <PageHeader
          eyebrow="Progreso"
          title="Récords y evolución"
          description="Tus mejores marcas, la eficiencia de cada latido y la constancia que sostiene la forma."
          actions={
            <>
              {isDemo && <Badge variant="warning">Datos demo</Badge>}
              <Button asChild variant="outline" size="sm">
                <Link href="/">Panel</Link>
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
              <AlertTitle>No se pudieron cargar los datos de progreso</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </Alert>
        )}

        {/* Récords personales */}
        <Card className="panel mt-5 overflow-hidden">
          <MiniPanelHeader
            icon={Trophy}
            title="Récords personales"
            description="Mejor best effort histórico por distancia, con fecha, actividad y número de intentos"
            right={
              <Badge variant="outline">
                {recordsWithData} de {recordRows.length} distancias
              </Badge>
            }
          />
          <CardContent className="px-0 pt-2 pb-0">
            {recordsWithData === 0 ? (
              <div className="px-5 pb-5">
                <EmptyBlock
                  title="Sin best efforts disponibles"
                  description="Las actividades actuales no llegan a 400 m o no tienen distancia utilizable."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-[860px]">
                  <TableHeader>
                    <TableRow className="border-white/[0.06] hover:bg-transparent">
                      <TableHead className="pl-5">Distancia</TableHead>
                      <TableHead className="text-right">Mejor marca</TableHead>
                      <TableHead className="text-right">Ritmo /{units}</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Actividad</TableHead>
                      <TableHead className="text-right">2ª mejor</TableHead>
                      <TableHead className="pr-5 text-right">Intentos</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recordRows.map((row) => {
                      const hasBest = row.best !== null;
                      const delta =
                        row.best && row.secondDurationS !== null
                          ? row.secondDurationS - row.best.durationS
                          : null;
                      return (
                        <TableRow
                          key={row.key}
                          className={cn(
                            "border-white/[0.045]",
                            hasBest ? "hover:bg-primary/[0.035]" : "opacity-55",
                          )}
                        >
                          <TableCell className="pl-5">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "h-4 w-[3px] rounded-full",
                                  hasBest ? "bg-primary" : "bg-white/10",
                                )}
                              />
                              <span
                                className={cn(
                                  "text-[12.5px] font-medium",
                                  hasBest ? "text-slate-100" : "text-slate-500",
                                )}
                              >
                                {row.label}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="font-numeric text-right">
                            {row.best ? (
                              <span className="text-[15px] font-semibold text-[#ffb38a]">
                                {formatClock(row.best.durationS)}
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </TableCell>
                          <TableCell className="font-numeric text-right text-[12px] text-slate-200">
                            {row.best ? formatPaceValue(row.best.paceSPerKm, units) : "—"}
                          </TableCell>
                          <TableCell className="text-[11.5px] whitespace-nowrap text-slate-400">
                            {row.best ? formatDateShort(row.best.date) : "—"}
                          </TableCell>
                          <TableCell className="max-w-[240px]">
                            {row.best ? (
                              <Link
                                href={`/activities/${row.best.activityId}`}
                                className="block truncate text-[12px] font-medium text-slate-200 transition-colors hover:text-[#ffb38a] focus-visible:underline focus-visible:outline-none"
                                title={row.best.activityName}
                              >
                                {row.best.activityName}
                              </Link>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </TableCell>
                          <TableCell className="font-numeric text-right text-[11.5px] text-slate-400">
                            {row.secondDurationS !== null ? (
                              <>
                                {formatClock(row.secondDurationS)}
                                {delta !== null && delta >= 0 && (
                                  <span className="ml-1.5 text-[10px] text-slate-600">
                                    +{formatNumber(delta, 1)} s
                                  </span>
                                )}
                              </>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="font-numeric pr-5 text-right text-[11.5px] text-slate-400">
                            {row.attempts > 0 ? row.attempts : "—"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="border-t border-white/[0.05] px-5 py-2.5 text-[10.5px] text-slate-600">
              Un «intento» es el mejor esfuerzo de esa distancia dentro de cada actividad. La marca
              se interpola en los bordes de la ventana deslizante.
            </p>
          </CardContent>
        </Card>

        {/* Gráficas de progresión */}
        <div className="mt-5 grid items-stretch gap-5 xl:grid-cols-2">
          {/* Best efforts */}
          <Card className="panel flex flex-col overflow-hidden">
            <MiniPanelHeader
              icon={TrendingUp}
              title="Progresión de best efforts"
              description="Cada punto es un intento; la escalera naranja es tu mejor marca acumulada"
              right={
                <Select
                  value={selectedKey}
                  onValueChange={(value) => setSelectedKey(value as BestEffortKey)}
                >
                  <SelectTrigger
                    className="h-8 w-[132px] text-[11.5px]"
                    aria-label="Distancia para la progresión de best efforts"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {recordRows.map((row) => (
                      <SelectItem key={row.key} value={row.key} disabled={row.attempts === 0}>
                        {row.label} · {row.attempts}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              }
            />
            <CardContent className="flex flex-1 flex-col pt-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#38bdf8]" /> Intento
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[2px] w-4 rounded-full bg-[#fb923c]" /> Mejor acumulado
                  </span>
                </div>
                {selectedRecord?.best && (
                  <span className="font-mono text-[9.5px] text-slate-600">
                    PR {formatClock(selectedRecord.best.durationS)} ·{" "}
                    {formatDateShort(selectedRecord.best.date)}
                  </span>
                )}
              </div>
              {attemptsForSelected.length > 0 ? (
                <div className="h-[300px] w-full">
                  <BestEffortProgressionChart attempts={attemptsForSelected} />
                </div>
              ) : (
                <EmptyBlock
                  title="Sin intentos para esta distancia"
                  description="Ninguna actividad de tu historial llega a cubrir esta distancia."
                />
              )}
              <p className="mt-1 text-[10px] text-slate-600">
                Eje Y invertido: cuanto más arriba, más rápida es la marca. La línea escalonada
                solo baja cuando bates tu récord.
              </p>
            </CardContent>
          </Card>

          {/* Eficiencia velocidad-FC */}
          <Card className="panel flex flex-col overflow-hidden">
            <MiniPanelHeader
              icon={HeartPulse}
              title="Eficiencia velocidad-FC (EF)"
              description="Velocidad equivalente en llano (GAP) por latido en tus carreras"
              right={
                efficiencyStats?.changePct !== null && efficiencyStats !== null ? (
                  <Badge
                    variant={efficiencyStats.changePct >= 0 ? "success" : "warning"}
                    className="normal-case tracking-normal"
                  >
                    {efficiencyStats.changePct >= 0 ? (
                      <TrendingUp className="size-3" />
                    ) : (
                      <TrendingDown className="size-3" />
                    )}
                    {efficiencyStats.changePct > 0 ? "+" : ""}
                    {formatNumber(efficiencyStats.changePct, 1)} % vs. 1ª mitad
                  </Badge>
                ) : undefined
              }
            />
            <CardContent className="flex flex-1 flex-col pt-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#22d3ee]" /> EF por salida
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[2px] w-4 rounded-full bg-[#fb923c]" /> Tendencia (6
                    sesiones)
                  </span>
                </div>
                {efficiencyStats && (
                  <span className="font-mono text-[9.5px] text-slate-600">
                    Última {formatNumber(efficiencyStats.latest.ef, 2)} · máx.{" "}
                    {formatNumber(efficiencyStats.best.ef, 2)}
                  </span>
                )}
              </div>
              {efficiencyPoints.length > 0 ? (
                <div className="h-[300px] w-full">
                  <EfficiencyChart points={efficiencyPoints} />
                </div>
              ) : (
                <EmptyBlock
                  title="Sin datos suficientes para EF"
                  description="Necesitas salidas de carrera con FC media y ritmo GAP. Importa actividades con pulsómetro o sincronízalas desde Strava."
                />
              )}
              <p className="mt-1 text-[10px] leading-relaxed text-slate-600">
                EF = (60 000 / ritmo GAP en s/km) / FC media, en m/min por latido. Sesiones con
                misma EF y menos pulso = mejora aeróbica. {efficiencyStats?.count ?? 0} salidas
                válidas.
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Resumen mensual / anual */}
        <Card className="panel mt-5 overflow-hidden">
          <MiniPanelHeader
            icon={BarChart3}
            title="Resumen mensual y anual"
            description="Volumen, desnivel, ritmo, GAP, FC y carga agregados por periodo"
            right={
              <div
                className="inline-flex rounded-lg border border-white/[0.07] bg-black/20 p-0.5"
                role="group"
                aria-label="Agrupación del resumen"
              >
                {(
                  [
                    { id: "month", label: "Mensual" },
                    { id: "year", label: "Anual" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={summaryMode === option.id}
                    onClick={() => setSummaryMode(option.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[10.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      summaryMode === option.id
                        ? "bg-primary/20 text-[#ffb38a]"
                        : "text-slate-500 hover:text-slate-200",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            }
          />
          <CardContent className="px-0 pt-3 pb-0">
            {summaryRows.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyBlock
                  title="Sin periodos que resumir"
                  description="No hay actividades con fecha válida en el historial."
                />
              </div>
            ) : (
              <div className="max-h-[430px] overflow-auto">
                <Table className="min-w-[880px]">
                  <TableHeader className="sticky top-0 z-10 bg-[#0c121a] shadow-[0_1px_0_rgba(255,255,255,0.06)]">
                    <TableRow className="border-0 hover:bg-transparent">
                      <TableHead className="pl-5">Periodo</TableHead>
                      <TableHead className="text-right">Sesiones</TableHead>
                      <TableHead className="text-right">Distancia</TableHead>
                      <TableHead className="text-right">Tiempo</TableHead>
                      <TableHead className="text-right">Desnivel +</TableHead>
                      <TableHead className="text-right">Ritmo medio</TableHead>
                      <TableHead className="text-right">GAP medio</TableHead>
                      <TableHead className="text-right">FC media</TableHead>
                      <TableHead className="pr-5 text-right">Carga (rTSS)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summaryRows.map((row) => (
                      <TableRow key={row.key} className="border-white/[0.045]">
                        <TableCell className="pl-5 text-[12px] font-medium whitespace-nowrap text-slate-100">
                          {row.label}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-slate-300">
                          {row.summary.count}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-slate-100">
                          {formatDistance(row.summary.distanceM, units, 1)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-slate-300">
                          {formatClock(row.summary.movingTimeS)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-orange-200/90">
                          {formatElevation(row.summary.elevationGainM)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-slate-100">
                          {formatPace(row.summary.avgPaceSPerKm, units, false)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-cyan-300/85">
                          {formatPace(row.summary.avgGapSPerKm, units, false)}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-slate-300">
                          {row.summary.avgHr !== null ? Math.round(row.summary.avgHr) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric pr-5 text-right text-[12px] text-slate-300">
                          {formatNumber(row.summary.totalRtss, 0)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="border-t border-white/[0.05] px-5 py-2.5 text-[10.5px] text-slate-600">
              {summaryMode === "month"
                ? "Todos los meses con actividad, del más reciente al más antiguo. Los promedios ponderan por tiempo en movimiento."
                : "Todos los años con actividad. Los promedios ponderan por tiempo en movimiento."}
            </p>
          </CardContent>
        </Card>

        {/* Consistencia 52 semanas */}
        <Card className="panel mt-5 overflow-hidden">
          <CardHeader className="flex flex-col gap-3 pb-0 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                <CalendarDays className="size-3.5" />
              </span>
              <div>
                <CardTitle>Consistencia · últimas {CONSISTENCY_WEEKS} semanas</CardTitle>
                <CardDescription className="mt-0.5">
                  Un año de kilómetros diarios: la constancia sostiene la forma (CTL)
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {[
                { label: "Días activos", value: `${consistency.activeDays}`, suffix: `/ ${CONSISTENCY_WEEKS * 7}` },
                { label: "Racha actual", value: `${consistency.currentStreak}`, suffix: consistency.currentStreak === 1 ? "día" : "días" },
                { label: "Mejor racha", value: `${consistency.longestStreak}`, suffix: consistency.longestStreak === 1 ? "día" : "días" },
                { label: "Kilómetros", value: formatNumber(consistency.totalKm, 0), suffix: units },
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
              activities={items.map((item) => item.activity)}
              endKey={calendarRange.endKey}
              weeks={CONSISTENCY_WEEKS}
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <CalendarLegend />
              <p className="text-[10px] text-slate-600">
                {consistency.activities} actividades en el último año ·{" "}
                <Flame className="inline size-3 text-primary/80" /> la intensidad crece con los km
                del día
              </p>
            </div>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-[10px] text-slate-700">
          OverPulse · best efforts por ventana deslizante interpolada · EF calculada con velocidad
          GAP y FC media · {isDemo ? "datos de demostración" : "datos privados de tu cuenta"}
        </p>
      </div>
    </div>
  );
}
