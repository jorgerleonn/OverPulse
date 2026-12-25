"use client";

import type { ComponentType } from "react";
import { Mountain, Trophy, Waves } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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

const ZONE_COLORS = ["#38bdf8", "#34d399", "#facc15", "#fb923c", "#f43f5e"] as const;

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
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center">
            <p className="text-xs font-medium text-slate-300">Sin marcas parciales</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              La actividad no llega a 400 m o no tiene distancia suficiente.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {efforts.map((effort) => (
              <li
                key={effort.key}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-slate-200">
                    <span className="h-3 w-[2px] rounded-full bg-primary/80" />
                    {effort.label}
                  </p>
                  <p className="mt-0.5 pl-3.5 font-mono text-[10px] text-slate-500">
                    {formatDistance(effort.startDistanceM)} → {formatDistance(effort.endDistanceM)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-numeric text-[15px] leading-none font-semibold text-white">
                    {formatClock(effort.durationS)}
                  </p>
                  <p className="font-mono mt-1 text-[10px] text-cyan-300/80">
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
        <span className="text-[11px] font-medium text-slate-300">{label}</span>
        <span className="font-numeric text-[10.5px] text-slate-500">
          {empty || totalSeconds <= 0 ? "Sin datos" : formatClock(totalSeconds)}
        </span>
      </div>
      <div
        className="flex h-3.5 w-full overflow-hidden rounded-md bg-white/[0.05] ring-1 ring-white/[0.04] ring-inset"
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

export function ZonesCard({ zones }: { zones: ZoneSummary | null | undefined }) {
  const safeZones: ZoneSummary = {
    hr: zones?.hr ?? [],
    pace: zones?.pace ?? [],
    gap: zones?.gap ?? [],
  };
  const names =
    safeZones.hr.length === 5 && safeZones.hr.every((bucket) => bucket.name)
      ? safeZones.hr.map((bucket) => bucket.name)
      : ["Recuperación", "Aeróbico", "Tempo", "Umbral", "VO₂ máx"];

  const hrTotal = safeZones.hr.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const paceTotal = safeZones.pace.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const gapTotal = safeZones.gap.reduce((sum, bucket) => sum + bucket.seconds, 0);
  const allEmpty = hrTotal + paceTotal + gapTotal <= 0;

  return (
    <Card className="panel">
      <CardHeader className="pb-0">
        <PanelTitle
          icon={Waves}
          title="Zonas de intensidad"
          description="FC sobre tiempo con pulso · Ritmo y GAP sobre tiempo en movimiento"
        />
      </CardHeader>
      <CardContent className="pt-4">
        {allEmpty ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center">
            <p className="text-xs font-medium text-slate-300">Sin datos de zonas</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              La actividad no incluye frecuencia cardíaca ni velocidad suficiente para clasificar
              el esfuerzo.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            <ZoneBarRow label="Frecuencia cardíaca" buckets={safeZones.hr} empty={hrTotal <= 0} />
            <ZoneBarRow label="Ritmo real" buckets={safeZones.pace} empty={paceTotal <= 0} />
            <ZoneBarRow label="Ritmo GAP" buckets={safeZones.gap} empty={gapTotal <= 0} />
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-white/[0.05] pt-3">
          {names.map((name, index) => (
            <span key={`${name}-${index}`} className="inline-flex items-center gap-1.5 text-[10px] text-slate-400">
              <span
                className="size-2 rounded-[2px]"
                style={{ backgroundColor: ZONE_COLORS[index] }}
              />
              <span className="font-mono text-slate-500">Z{index + 1}</span>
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
    <Card className="panel">
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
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
          <p className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-[11px] text-slate-500">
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
                    <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-slate-300">
                      <span
                        className="size-2 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{bucket.label}</span>
                      <span className="font-mono shrink-0 text-[9.5px] text-slate-600">{range}</span>
                    </span>
                    <span className="font-numeric shrink-0 text-[11px] text-slate-200">
                      {formatPercent(bucket.timePct, 0)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${width}%`, backgroundColor: color }}
                      />
                    </div>
                    <span
                      className={cn(
                        "font-numeric w-14 shrink-0 text-right text-[9.5px] text-slate-500",
                        width === 0 && "text-slate-700",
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
        <div className="mt-3 flex items-center justify-between border-t border-white/[0.05] pt-2.5 font-mono text-[9.5px] text-slate-600">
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
