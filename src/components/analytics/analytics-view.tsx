"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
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
import { ChartInfo } from "@/components/charts/chart-info";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { CHART_GUIDES } from "@/lib/chart-guides";
import { summarizeActivities, type PeriodSummary } from "@/lib/dashboard";
import {
  formatClock,
  formatDateShort,
  formatDistance,
  formatElevation,
  formatNumber,
  formatPace,
  formatPaceValue,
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

const MONTHS_SHORT = [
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
  return `${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function buildSummaryRows(items: AnalyticsItem[], mode: SummaryMode): PeriodRow[] {
  const grouped = new Map<string, ActivityRecord[]>();
  for (const item of items) {
    const date = new Date(item.activity.started_at);
    if (!Number.isFinite(date.getTime())) continue;
    const key =
      mode === "month"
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
      label: periodLabel(key, mode),
      summary: summarizeActivities(activities),
    }));
}

function EmptyBlock({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex h-[260px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-surface-inset px-6 text-center">
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <p className="max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}

function SummaryTable({ rows, units }: { rows: PeriodRow[]; units: Units }) {
  return (
    <div className="overflow-x-auto">
      <Table className="min-w-[880px]">
        <TableHeader className="sticky top-0 z-10 bg-surface-inset">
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
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="pl-5 text-[12px] font-medium whitespace-nowrap text-foreground">
                {row.label}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-muted-foreground">
                {row.summary.count}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-foreground">
                {formatDistance(row.summary.distanceM, units, 1)}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-muted-foreground">
                {formatClock(row.summary.movingTimeS)}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-muted-foreground">
                {formatElevation(row.summary.elevationGainM)}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-foreground">
                {formatPace(row.summary.avgPaceSPerKm, units, false)}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-info">
                {formatPace(row.summary.avgGapSPerKm, units, false)}
              </TableCell>
              <TableCell className="font-numeric text-right text-[12px] text-muted-foreground">
                {row.summary.avgHr !== null ? Math.round(row.summary.avgHr) : "—"}
              </TableCell>
              <TableCell className="font-numeric pr-5 text-right text-[12px] text-muted-foreground">
                {formatNumber(row.summary.totalRtss, 0)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function AnalyticsView({ items, units, isDemo, loadError }: AnalyticsViewProps) {
  /* ----------------------------- Récords PR ----------------------------- */
  const recordRows = React.useMemo<RecordRow[]>(() => {
    return BEST_EFFORT_DEFINITIONS.map((definition) => {
      const attempts: Array<{ effort: BestEffort; activity: ActivityRecord }> = [];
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
  const monthlyRows = React.useMemo(() => buildSummaryRows(items, "month"), [items]);
  const yearlyRows = React.useMemo(() => buildSummaryRows(items, "year"), [items]);

  /* ----------------------------- Render --------------------------------- */
  if (items.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1400px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <PageHeader
          title="Progreso"
          description="Evolución física real: eficiencia, mejores marcas y resumen comparativo."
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
        <Card className="mt-5">
          <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-surface-subtle text-muted-foreground">
              <Trophy className="size-5" />
            </span>
            <h2 className="mt-4 text-lg font-semibold tracking-tight text-foreground">
              Aún no hay marcas que perseguir
            </h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
              Cuando importes tus primeras actividades calcularemos tus best efforts de 400 m a
              maratón, tu eficiencia velocidad-FC y tu evolución mensual y anual.
            </p>
            <Button asChild className="mt-6">
              <Link href="/import">
                <UploadCloud className="size-4" /> Importar actividades{" "}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
      <PageHeader
        title="Progreso"
        description="Evolución física real: eficiencia velocidad-FC, mejores marcas y resumen comparativo mensual y anual."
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
            <AlertTitle>No se pudieron cargar los datos de progreso</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </div>
        </Alert>
      )}

      {/* HERO: Eficiencia velocidad-FC */}
      <Card className="panel relative mt-5 overflow-visible">
        <ChartInfo guide={CHART_GUIDES.ef} className="absolute top-4 right-4 z-10" />
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0 pr-12">
          <div className="min-w-0">
            <CardTitle>Eficiencia velocidad-FC (EF)</CardTitle>
            <CardDescription className="mt-0.5">
              Velocidad equivalente en llano (GAP) por latido en tus carreras: la curva que mide tu
              progreso aeróbico real
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {efficiencyStats && (
              <>
                <div>
                  <p className="text-[10px] font-medium tracking-[0.05em] text-muted-foreground uppercase">
                    Última
                  </p>
                  <p className="font-numeric mt-1 text-[17px] leading-none font-semibold text-foreground">
                    {formatNumber(efficiencyStats.latest.ef, 2)}
                    <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                      m/min·bpm
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-medium tracking-[0.05em] text-muted-foreground uppercase">
                    Mejor
                  </p>
                  <p className="font-numeric mt-1 text-[17px] leading-none font-semibold text-foreground">
                    {formatNumber(efficiencyStats.best.ef, 2)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-medium tracking-[0.05em] text-muted-foreground uppercase">
                    Sesiones
                  </p>
                  <p className="font-numeric mt-1 text-[17px] leading-none font-semibold text-foreground">
                    {efficiencyStats.count}
                  </p>
                </div>
                {efficiencyStats.changePct !== null && (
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
                )}
              </>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-3">
          <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-primary" /> EF por salida
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-[2px] w-4 rounded-full bg-primary" /> Tendencia (6 sesiones)
            </span>
            <span className="ml-auto text-[10px] text-faint">
              m/min de GAP por latido · más arriba = mejor
            </span>
          </div>
          {efficiencyPoints.length > 0 ? (
            <div className="h-[340px] w-full">
              <EfficiencyChart points={efficiencyPoints} />
            </div>
          ) : (
            <EmptyBlock
              title="Sin datos suficientes para EF"
              description="Necesitas salidas de carrera con FC media y ritmo GAP. Importa actividades con pulsómetro o sincronízalas desde Strava."
            />
          )}
          <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
            EF = (60 000 / ritmo GAP en s/km) / FC media. Si la tendencia sube con el mismo esfuerzo
            percibido, tu base aeróbica está mejorando.
          </p>
        </CardContent>
      </Card>

      {/* Resumen comparativo continuo: mensual + anual */}
      <Card className="panel mt-5 overflow-hidden">
        <CardHeader className="pb-0">
          <CardTitle>Resumen comparativo</CardTitle>
          <CardDescription className="mt-0.5">
            Volumen, desnivel, ritmo, GAP, FC y carga agregados por periodo. Los promedios ponderan
            por tiempo en movimiento.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 pt-3 pb-0">
          <div className="flex items-baseline justify-between gap-3 px-5 pb-2">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-foreground uppercase">
              Mensual
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              {monthlyRows.length} {monthlyRows.length === 1 ? "mes" : "meses"} con actividad
            </p>
          </div>
          {monthlyRows.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyBlock
                title="Sin periodos que resumir"
                description="No hay actividades con fecha válida en el historial."
              />
            </div>
          ) : (
            <div className="max-h-[360px] overflow-auto border-y border-border-subtle">
              <SummaryTable rows={monthlyRows} units={units} />
            </div>
          )}

          <div className="flex items-baseline justify-between gap-3 border-t border-border px-5 pt-4 pb-2">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-foreground uppercase">
              Anual
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              {yearlyRows.length} {yearlyRows.length === 1 ? "año" : "años"} con actividad
            </p>
          </div>
          {yearlyRows.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyBlock
                title="Sin años que resumir"
                description="No hay actividades con fecha válida en el historial."
              />
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-border-subtle">
              <SummaryTable rows={yearlyRows} units={units} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Récords personales */}
      <Card className="panel mt-5 overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
          <div>
            <CardTitle>Récords personales</CardTitle>
            <CardDescription className="mt-0.5">
              Mejor best effort histórico por distancia, con fecha, actividad y número de intentos
            </CardDescription>
          </div>
          <Badge variant="outline">
            {recordsWithData} de {recordRows.length} distancias
          </Badge>
        </CardHeader>
        <CardContent className="px-0 pt-3 pb-0">
          {recordsWithData === 0 ? (
            <div className="px-5 pb-5">
              <EmptyBlock
                title="Sin best efforts disponibles"
                description="Las actividades actuales no llegan a 400 m o no tienen distancia utilizable."
              />
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-border-subtle">
              <Table className="min-w-[860px]">
                <TableHeader>
                  <TableRow className="border-border-subtle hover:bg-transparent">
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
                          "border-border-subtle",
                          !hasBest && "opacity-55",
                        )}
                      >
                        <TableCell className="pl-5">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "h-4 w-[3px] rounded-full",
                                hasBest ? "bg-primary" : "bg-border",
                              )}
                            />
                            <span
                              className={cn(
                                "text-[12.5px] font-medium",
                                hasBest ? "text-foreground" : "text-muted-foreground",
                              )}
                            >
                              {row.label}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="font-numeric text-right">
                          {row.best ? (
                            <span className="text-[15px] font-semibold text-primary">
                              {formatClock(row.best.durationS)}
                            </span>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[12px] text-foreground">
                          {row.best ? formatPaceValue(row.best.paceSPerKm, units) : "—"}
                        </TableCell>
                        <TableCell className="text-[11.5px] whitespace-nowrap text-muted-foreground">
                          {row.best ? formatDateShort(row.best.date) : "—"}
                        </TableCell>
                        <TableCell className="max-w-[280px]">
                          {row.best ? (
                            <Link
                              href={`/activities/${row.best.activityId}`}
                              className="block truncate text-[12px] font-medium text-foreground transition-colors hover:text-primary focus-visible:underline focus-visible:outline-none"
                              title={row.best.activityName}
                            >
                              {row.best.activityName}
                            </Link>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </TableCell>
                        <TableCell className="font-numeric text-right text-[11.5px] text-muted-foreground">
                          {row.secondDurationS !== null ? (
                            <>
                              {formatClock(row.secondDurationS)}
                              {delta !== null && delta >= 0 && (
                                <span className="ml-1.5 text-[10px] text-faint">
                                  +{formatNumber(delta, 1)} s
                                </span>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="font-numeric pr-5 text-right text-[11.5px] text-muted-foreground">
                          {row.attempts > 0 ? row.attempts : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="border-t border-border-subtle px-5 py-2.5 text-[10.5px] text-muted-foreground">
            Un «intento» es el mejor esfuerzo de esa distancia dentro de cada actividad. La marca se
            interpola en los bordes de la ventana deslizante.
          </p>
        </CardContent>
      </Card>

      {/* Progresión de best efforts */}
      <Card className="panel relative mt-5 overflow-visible">
        <ChartInfo
          guide={CHART_GUIDES.bestEffortProgression}
          className="absolute top-4 right-4 z-10"
        />
        <CardHeader className="pb-0 pr-12">
          <CardTitle>Progresión de best efforts</CardTitle>
          <CardDescription className="mt-0.5">
            Cada punto es un intento; la línea escalonada es tu mejor marca acumulada
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-info" /> Intento
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-4 rounded-full bg-primary" /> Mejor acumulado
              </span>
              {selectedRecord?.best && (
                <span className="font-mono text-[10px] text-faint">
                  PR {formatClock(selectedRecord.best.durationS)} ·{" "}
                  {formatDateShort(selectedRecord.best.date)}
                </span>
              )}
            </div>
            <Select
              value={selectedKey}
              onValueChange={(value) => setSelectedKey(value as BestEffortKey)}
            >
              <SelectTrigger
                className="h-8 w-[136px] text-[11.5px]"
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
          </div>
          {attemptsForSelected.length > 0 ? (
            <div className="h-[320px] w-full">
              <BestEffortProgressionChart attempts={attemptsForSelected} />
            </div>
          ) : (
            <EmptyBlock
              title="Sin intentos para esta distancia"
              description="Ninguna actividad de tu historial llega a cubrir esta distancia."
            />
          )}
          <p className="mt-1 text-[10.5px] text-muted-foreground">
            Eje Y invertido: cuanto más arriba, más rápida es la marca. La línea escalonada solo
            baja cuando bates tu récord.
          </p>
        </CardContent>
      </Card>

      <p className="mt-6 text-center text-[10.5px] text-faint">
        Best efforts por ventana deslizante interpolada · EF calculada con velocidad GAP y FC media
        · {isDemo ? "datos de demostración" : "datos privados de tu cuenta"}
      </p>
    </div>
  );
}
