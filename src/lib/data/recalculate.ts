import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recomputeFromColumns } from "@/lib/analytics/metrics";
import type {
  ActivitySummaryMetrics,
  AnalyticsSettings,
  StreamColumns,
} from "@/lib/analytics/types";

/** Error con código HTTP controlado para recálculos. */
export class RecalcError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "RecalcError";
    this.status = status;
  }
}

function round(value: number | null | undefined, digits = 1): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Campos de `activities` que se derivan del motor de métricas. */
export function activityMetricsPatchFromSummary(
  summary: ActivitySummaryMetrics,
): Record<string, unknown> {
  return {
    elapsed_time_s: Math.max(0, Math.round(summary.elapsedTimeS)),
    moving_time_s: Math.max(0, Math.round(summary.movingTimeS)),
    distance_m: round(summary.distanceM) ?? 0,
    elevation_gain_m: round(summary.elevationGainM) ?? 0,
    elevation_loss_m: round(summary.elevationLossM) ?? 0,
    min_elev_m: round(summary.minElevM),
    max_elev_m: round(summary.maxElevM),
    avg_pace_s_km: round(summary.avgPaceSPerKm),
    avg_gap_s_km: round(summary.avgGapSPerKm),
    avg_hr: round(summary.avgHr),
    max_hr: round(summary.maxHr),
    avg_cadence_spm: round(summary.avgCadence),
    avg_power_w: round(summary.avgPower),
    avg_stride_m: round(summary.avgStrideM, 2),
    trimp: round(summary.trimp),
    rtss: round(summary.rtss),
    aerobic_decoupling_pct: round(summary.aerobicDecouplingPct, 2),
  };
}

/**
 * Recalcula una actividad a partir de su `points_json` con los ajustes dados
 * y actualiza `activity_streams` + `activities`. Lanza RecalcError para
 * errores de negocio (sin streams, muestras insuficientes, no encontrada).
 */
export async function recalculateActivityById(
  supabase: SupabaseClient,
  userId: string,
  activityId: string,
  settings: AnalyticsSettings,
): Promise<void> {
  const { data: stream, error: streamReadError } = await supabase
    .from("activity_streams")
    .select("activity_id, points_json")
    .eq("activity_id", activityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (streamReadError) throw new Error("No se pudieron leer los streams.");
  if (!stream) {
    throw new RecalcError(
      "La actividad no tiene streams guardados; vuelve a importar el archivo FIT para recalcular.",
      404,
    );
  }

  const columns = stream.points_json as StreamColumns | null;
  if (!columns || !Array.isArray(columns.t) || columns.t.length < 2) {
    throw new RecalcError("Los streams de la actividad no contienen muestras suficientes.", 422);
  }

  const metrics = recomputeFromColumns(columns, settings);

  const { error: streamUpdateError } = await supabase
    .from("activity_streams")
    .update({
      points_json: metrics.streams.columns,
      splits_km: metrics.splits,
      best_efforts: metrics.bestEfforts,
      zones: metrics.zones,
      grade_distribution: metrics.gradeDistribution,
    })
    .eq("activity_id", activityId)
    .eq("user_id", userId);

  if (streamUpdateError) throw new Error("No se pudieron actualizar los streams recalculados.");

  const { data: updated, error: activityUpdateError } = await supabase
    .from("activities")
    .update(activityMetricsPatchFromSummary(metrics.summary))
    .eq("id", activityId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();

  if (activityUpdateError) {
    throw new Error("No se pudo actualizar el resumen de la actividad.");
  }
  if (!updated) throw new RecalcError("Actividad no encontrada.", 404);
}
