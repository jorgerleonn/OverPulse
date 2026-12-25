"use client";

import { Timer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Split, Units } from "@/lib/analytics/types";
import {
  formatElevation,
  formatNumber,
  formatPaceValue,
} from "@/lib/format";
import { cn } from "@/lib/utils";

const KM = 1000;
const MILE = 1609.344;

export function SplitsCard({ splits, units }: { splits: Split[]; units: Units }) {
  const unitMeters = units === "mi" ? MILE : KM;
  const unitLabel = units === "mi" ? "mi" : "km";

  const fastestPace = splits.reduce<number | null>((best, split) => {
    if (!(split.paceSPerKm > 0)) return best;
    return best === null || split.paceSPerKm < best ? split.paceSPerKm : best;
  }, null);
  const fastestIndex =
    fastestPace === null
      ? -1
      : splits.findIndex((split) => Math.abs(split.paceSPerKm - fastestPace) < 1e-6);

  return (
    <Card className="panel overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-1">
        <div>
          <CardTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
              <Timer className="size-3.5" />
            </span>
            Splits por {unitLabel}
          </CardTitle>
          <CardDescription className="mt-1.5">
            Interpolados exactamente por distancia acumulada: ritmo, GAP, desnivel, FC, cadencia
            y potencia de cada tramo.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {fastestIndex >= 0 && (
            <Badge variant="secondary" className="normal-case tracking-normal">
              Mejor tramo: #{splits[fastestIndex].index} · {formatPaceValue(fastestPace, units)}
            </Badge>
          )}
          <Badge variant="outline">
            {splits.length} {splits.length === 1 ? "tramo" : "tramos"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="px-0 pt-2 pb-0">
        {splits.length === 0 ? (
          <div className="mx-5 mb-5 rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center">
            <p className="text-[13px] font-medium text-slate-300">Sin splits disponibles</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              La actividad no tiene distancia suficiente o sus streams no incluyen datos
              utilizables.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[840px]">
              <TableHeader>
                <TableRow className="border-white/[0.06] hover:bg-transparent">
                  <TableHead className="w-12 pl-5">#</TableHead>
                  <TableHead className="text-right">Dist. ({unitLabel})</TableHead>
                  <TableHead className="min-w-[190px]">Ritmo /{unitLabel}</TableHead>
                  <TableHead className="text-right">GAP /{unitLabel}</TableHead>
                  <TableHead className="text-right">D+ / D−</TableHead>
                  <TableHead className="text-right">FC</TableHead>
                  <TableHead className="text-right">Cadencia</TableHead>
                  <TableHead className="pr-5 text-right">Potencia</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {splits.map((split, index) => {
                  const isFastest = index === fastestIndex;
                  const endValue = split.endDistanceM / unitMeters;
                  const barWidth =
                    fastestPace !== null && fastestPace > 0 && split.paceSPerKm > 0
                      ? Math.max(8, Math.min(100, (fastestPace / split.paceSPerKm) * 100))
                      : 0;

                  return (
                    <TableRow
                      key={split.index}
                      className={cn(
                        "border-white/[0.045]",
                        isFastest && "bg-primary/[0.055] hover:bg-primary/[0.075]",
                      )}
                    >
                      <TableCell className="font-numeric pl-5 text-[11px] text-slate-500">
                        {split.index}
                      </TableCell>
                      <TableCell className="font-numeric text-right text-xs text-slate-200">
                        <span>{formatNumber(endValue, 2)}</span>
                        {split.partial && (
                          <span className="ml-1.5 rounded bg-white/[0.06] px-1 py-0.5 text-[9px] tracking-wide text-slate-400 uppercase">
                            parcial
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-white/[0.07]">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                isFastest
                                  ? "bg-gradient-to-r from-[#ffb38a] to-primary"
                                  : "bg-gradient-to-r from-[#b45309] to-[#ff8a4c]",
                              )}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <span
                            className={cn(
                              "font-numeric text-[13px] font-medium",
                              isFastest ? "text-[#ffb38a]" : "text-slate-100",
                            )}
                          >
                            {formatPaceValue(split.paceSPerKm, units)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="font-numeric text-right text-xs text-cyan-300/90">
                        {formatPaceValue(split.gapSPerKm, units)}
                      </TableCell>
                      <TableCell className="font-numeric text-right text-[11.5px]">
                        <span className="text-orange-300/90">
                          +{formatNumber(Math.round(split.elevGainM))}
                        </span>
                        <span className="mx-1 text-slate-700">/</span>
                        <span className="text-sky-300/80">
                          −{formatNumber(Math.round(split.elevLossM))}
                        </span>
                      </TableCell>
                      <TableCell className="font-numeric text-right text-xs">
                        {split.avgHr !== null ? (
                          <>
                            <span className="text-slate-100">{Math.round(split.avgHr)}</span>
                            {split.maxHr !== null && (
                              <span className="ml-1 text-[10px] text-slate-500">
                                /{Math.round(split.maxHr)}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </TableCell>
                      <TableCell className="font-numeric text-right text-xs text-slate-300">
                        {split.avgCadence !== null ? Math.round(split.avgCadence) : "—"}
                      </TableCell>
                      <TableCell className="font-numeric pr-5 text-right text-xs text-slate-300">
                        {split.avgPower !== null ? `${Math.round(split.avgPower)} W` : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {splits.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] px-5 py-2.5 text-[10.5px] text-slate-600">
            <span>
              FC: media / máx del tramo · Ritmo y GAP en {unitLabel === "mi" ? "min/mi" : "min/km"} ·
              D+ / D− en metros
            </span>
            <span>
              Desnivel total: {formatElevation(splits.reduce((sum, split) => sum + split.elevGainM, 0))} D+
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
