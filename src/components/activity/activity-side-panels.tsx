"use client";

import type { ComponentType } from "react";
import { Mountain, Trophy, Waves } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ChartInfo } from "@/components/charts/chart-info";
import { CHART_GUIDES } from "@/lib/chart-guides";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BestEffort, GradeBucket, ZoneBucket, ZoneSummary } from "@/lib/analytics/types";
import {
  formatClock,
  formatDistance,
  formatElevation,
  formatNumber,
  formatPaceValue,
  formatPercent,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { ZONE_COLORS } from "@/lib/zone-palette";

const GRADE_COLORS_BY_KEY: Record<string, string> = {
  strong_down: "#22d3ee",
  down: "#60a5fa",
  flat: "#a3e635",
  mod_up: "#fb923c",
  steep_up: "#ef4444",
  wall: "#e879f9",
};

function PanelTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0">
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription className="mt-0.5">{description}</CardDescription> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Best efforts                                                               */
/* -------------------------------------------------------------------------- */

export function BestEffortsCard({ efforts }: { efforts: BestEffort[] }) {
  return (
    <Card className="panel">
      <CardHeader className="pb-0">
        <PanelTitle
          icon={Trophy}
          title="Best efforts"
          description="Mejor ventana deslizante dentro de esta actividad"
        />
      </CardHeader>
      <CardContent className="pt-3">
        {efforts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
            <p className="text-xs font-medium text-foreground/80">Sin marcas parciales</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              La actividad no llega a 400 m o no tiene distancia suficiente.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {efforts.map((effort) => (
              <li
                key={effort.key}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground">
                    <span className="h-3 w-[2px] rounded-full bg-primary/80" />
                    {effort.label}
                  </p>
                  <p className="mt-0.5 pl-3.5 font-mono text-[10px] text-muted-foreground">
                    {formatDistance(effort.startDistanceM)} → {formatDistance(effort.endDistanceM)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-numeric text-[15px] leading-none font-semibold text-foreground">
                    {formatClock(effort.durationS)}
                  </p>
                  <p className="font-mono mt-1 text-[10px] text-info">
                    {formatPaceValue(effort.paceSPerKm, "km")} /km
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Zonas FC / Ritmo / GAP                                                     */
/* -------------------------------------------------------------------------- */

function zonesSummaryText(label: string, buckets: ZoneBucket[]): string {
  return `${label}: ${buckets
    .map((bucket) => `Z${bucket.zone} ${Math.round(bucket.percent)}%`)
    .join(", ")}`;
}

function ZoneBarRow({
  label,
  buckets,
  empty,
}: {
  label: string;
  buckets: ZoneBucket[];
  empty: boolean;
}) {
  const totalSeconds = buckets.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const safeBuckets =
    buckets.length === 5
      ? buckets
      : [1, 2, 3, 4, 5].map((zone) => ({
          zone: zone as ZoneBucket["zone"],
          name: "",
          seconds: 0,
          percent: 0,
          min: null,
          max: null,
        }));

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-[11px] font-medium text-foreground/80">{label}</span>
        <span className="font-numeric text-[10.5px] text-muted-foreground">
          {empty || totalSeconds <= 0 ? "Sin datos" : formatClock(totalSeconds)}
        </span>
      </div>
      <div
        className="flex h-3.5 w-full overflow-hidden rounded-md bg-surface-subtle ring-1 ring-border ring-inset"
        role="img"
        aria-label={zonesSummaryText(label, safeBuckets)}
      >
        {!empty &&
          safeBuckets.map((bucket) => {
            const width = Math.max(0, Math.min(100, bucket.percent));
            if (width <= 0) return null;
            return (
              <div
                key={bucket.zone}
                className="flex h-full min-w-0 items-center justify-center overflow-hidden transition-[width]"
                style={{
                  width: `${width}%`,
                  backgroundColor: ZONE_COLORS[bucket.zone - 1] ?? "#64748b",
                }}
                title={`${bucket.name} · ${formatClock(bucket.seconds)} · ${formatPercent(bucket.percent, 1)}`}
              >
                {width >= 9 && (
                  <span className="font-numeric truncate px-1 text-[9px] font-bold text-[#071018]/80">
                    {Math.round(bucket.percent)}%
                  </span>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

function hrRangeText(bucket: ZoneBucket): string | null {
  if (bucket.min === null && bucket.max === null) return null;
  if (bucket.min !== null && bucket.max !== null) {
    return `${Math.round(bucket.min)}–${Math.round(bucket.max)} ppm`;
  }
  if (bucket.min !== null) return `${Math.round(bucket.min)}+ ppm`;
  return `< ${Math.round(bucket.max as number)} ppm`;
}

function safeZoneBuckets(buckets: ZoneBucket[]): ZoneBucket[] {
  return buckets.length === 5
    ? buckets
    : [1, 2, 3, 4, 5].map((zone) => ({
        zone: zone as ZoneBucket["zone"],
        name: "",
        seconds: 0,
        percent: 0,
        min: null,
        max: null,
      }));
}

export function ZonesCard({ zones }: { zones: ZoneSummary | null | undefined }) {
  const safeZones: ZoneSummary = {
    hr: safeZoneBuckets(zones?.hr ?? []),
    pace: safeZoneBuckets(zones?.pace ?? []),
    gap: safeZoneBuckets(zones?.gap ?? []),
  };
  const names =
    safeZones.hr.every((bucket) => bucket.name)
      ? safeZones.hr.map((bucket) => bucket.name)
      : ["Recuperación", "Aeróbico", "Tempo", "Umbral", "VO₂ máx"];

  const hrTotal = safeZones.hr.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const paceTotal = safeZones.pace.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const gapTotal = safeZones.gap.reduce((sum, bucket) => sum + bucket.seconds, 0);

  return (
    <Card className="panel relative overflow-visible">
      <ChartInfo guide={CHART_GUIDES.zones} className="absolute top-4 right-4 z-10" />
      <CardHeader className="pb-0 pr-12">
        <PanelTitle
          icon={Waves}
          title="Zonas de intensidad"
          description="Porcentaje del entrenamiento por zonas cardiacas (tiempo con pulso) · Ritmo y GAP sobre tiempo en movimiento"
        />
      </CardHeader>
      <CardContent className="pt-4">
        {/* Porcentaje del entreno por zonas cardiacas */}
        <section aria-label="Porcentaje del entrenamiento por zonas cardiacas">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
              Frecuencia cardíaca
            </p>
            <span className="font-numeric text-[10px] text-muted-foreground">
              {hrTotal > 0 ? formatClock(hrTotal) : "Sin datos"}
            </span>
          </div>

          {hrTotal > 0 ? (
            <div className="space-y-2.5" role="list">
              {safeZones.hr.map((bucket) => {
                const color = ZONE_COLORS[bucket.zone - 1] ?? "#64748b";
                const percent = Math.max(0, Math.min(100, bucket.percent));
                const name = bucket.name || names[bucket.zone - 1];
                const range = hrRangeText(bucket);
                return (
                  <div
                    key={bucket.zone}
                    role="listitem"
                    title={`Z${bucket.zone} ${name} · ${formatPercent(bucket.percent, 1)} del tiempo con pulso · ${formatClock(bucket.seconds)}${range ? ` · ${range}` : ""}`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="size-2 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: color }}
                          aria-hidden="true"
                        />
                        <span className="font-mono shrink-0 text-[9.5px] text-muted-foreground">
                          Z{bucket.zone}
                        </span>
                        <span className="truncate text-[11px] font-medium text-foreground/80">
                          {name}
                        </span>
                        {range ? (
                          <span className="font-mono shrink-0 text-[9px] text-faint">
                            {range}
                          </span>
                        ) : null}
                      </span>
                      <span className="font-numeric shrink-0 text-[11.5px] font-semibold text-foreground">
                        {formatPercent(bucket.percent, 1)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className="h-full rounded-full transition-[width]"
                          style={{ width: `${percent}%`, backgroundColor: color }}
                        />
                      </div>
                      <span className="font-numeric w-11 shrink-0 text-right text-[9.5px] text-muted-foreground">
                        {formatClock(bucket.seconds)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
              Esta actividad no tiene datos de frecuencia cardíaca; no se puede calcular el
              porcentaje del entrenamiento por zonas cardiacas.
            </p>
          )}
        </section>

        <div className="my-4 h-px bg-surface-subtle" />

        <div className="space-y-3.5">
          <ZoneBarRow label="Ritmo real" buckets={safeZones.pace} empty={paceTotal <= 0} />
          <ZoneBarRow label="Ritmo GAP" buckets={safeZones.gap} empty={gapTotal <= 0} />
        </div>

        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-border pt-3">
          {names.map((name, index) => (
            <span key={`${name}-${index}`} className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span
                className="size-2 rounded-[2px]"
                style={{ backgroundColor: ZONE_COLORS[index] }}
              />
              <span className="font-mono text-muted-foreground">Z{index + 1}</span>
              {name}
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Distribución por pendiente                                                 */
/* -------------------------------------------------------------------------- */

export function GradeDistributionCard({ buckets }: { buckets: GradeBucket[] }) {
  const hasData = buckets.length > 0;
  return (
    <Card className="panel relative overflow-visible">
      <ChartInfo guide={CHART_GUIDES.grade} className="absolute top-4 right-4 z-10" />
      <CardHeader className="flex flex-row items-start justify-between gap-2 pr-12 pb-0">
        <PanelTitle
          icon={Mountain}
          title="Distribución por pendiente"
          description="Tiempo y distancia en cada rango (pendiente suavizada)"
        />
        <Badge variant="outline" className="mt-1">
          {buckets.length} rangos
        </Badge>
      </CardHeader>
      <CardContent className="pt-4">
        {!hasData ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-[11px] text-muted-foreground">
            No hay datos de pendiente para esta actividad.
          </p>
        ) : (
          <div className="space-y-2.5">
            {buckets.map((bucket) => {
              const color = GRADE_COLORS_BY_KEY[bucket.key] ?? "#94a3b8";
              const width = Math.max(0, Math.min(100, bucket.timePct));
              const range =
                bucket.minPct === null
                  ? `< ${bucket.maxPct ?? 0} %`
                  : bucket.maxPct === null
                    ? `> +${bucket.minPct} %`
                    : `${bucket.minPct > 0 ? "+" : ""}${bucket.minPct} a ${
                        bucket.maxPct > 0 ? "+" : ""
                      }${bucket.maxPct} %`;
              return (
                <div
                  key={bucket.key}
                  title={`${bucket.label} · ${formatClock(bucket.seconds)} · ${formatPercent(bucket.timePct, 1)} del tiempo · ${formatDistance(bucket.distanceM)}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-foreground/80">
                      <span
                        className="size-2 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{bucket.label}</span>
                      <span className="font-mono shrink-0 text-[9.5px] text-faint">{range}</span>
                    </span>
                    <span className="font-numeric shrink-0 text-[11px] text-foreground">
                      {formatPercent(bucket.timePct, 0)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${width}%`, backgroundColor: color }}
                      />
                    </div>
                    <span
                      className={cn(
                        "font-numeric w-14 shrink-0 text-right text-[9.5px] text-muted-foreground",
                        width === 0 && "text-faint",
                      )}
                    >
                      {formatDistance(bucket.distanceM)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 font-mono text-[9.5px] text-faint">
          <span>% tiempo en movimiento</span>
          <span>distancia recorrida</span>
        </div>
      </CardContent>
    </Card>
  );
}

/** Pequeña ayuda de formato reutilizada en la vista de detalle. */
export function formatDesnivel(gainM: number, lossM: number): string {
  return `${formatElevation(gainM, true)} / −${formatNumber(Math.round(lossM))} m`;
}
