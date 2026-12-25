import "server-only";
import { recomputeFromColumns } from "@/lib/analytics/metrics";
import type {
  ActivitySummaryMetrics,
  AnalyticsSettings,
  StreamColumns,
} from "@/lib/analytics/types";
import { queryOne, withTransaction } from "@/lib/db";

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
 * y actualiza `activity_streams` + `activities` en una transacción. Lanza
 * RecalcError para errores de negocio (sin streams, muestras insuficientes,
 * no encontrada).
 */
export async function recalculateActivityById(
  userId: string,
  activityId: string,
  settings: AnalyticsSettings,
): Promise<void> {
  let stream: { points_json: StreamColumns | null } | null;
  try {
    stream = await queryOne<{ points_json: StreamColumns | null }>(
      `select points_json
         from public.activity_streams
        where activity_id = $1 and user_id = $2
        limit 1`,
      [activityId, userId],
    );
  } catch {
    throw new Error("No se pudieron leer los streams.");
  }

  if (!stream) {
    throw new RecalcError(
      "La actividad no tiene streams guardados; vuelve a importar el archivo FIT para recalcular.",
      404,
    );
  }

  const columns = stream.points_json;
  if (!columns || !Array.isArray(columns.t) || columns.t.length < 2) {
    throw new RecalcError("Los streams de la actividad no contienen muestras suficientes.", 422);
  }

  const metrics = recomputeFromColumns(columns, settings);
  const patch = activityMetricsPatchFromSummary(metrics.summary);
  const columnsToUpdate = Object.keys(patch).filter((column) => /^[a-z_]+$/.test(column));
  if (columnsToUpdate.length === 0) {
    throw new Error("No hay métricas que actualizar.");
  }
  const setClause = columnsToUpdate.map((column, index) => `${column} = $${index + 3}`).join(", ");

  await withTransaction(async (client) => {
    const streamUpdate = await client.query(
      `update public.activity_streams
          set points_json = $3::jsonb,
              splits_km = $4::jsonb,
              best_efforts = $5::jsonb,
              zones = $6::jsonb,
              grade_distribution = $7::jsonb
        where activity_id = $1 and user_id = $2`,
      [
        activityId,
        userId,
        JSON.stringify(metrics.streams.columns),
        JSON.stringify(metrics.splits),
        JSON.stringify(metrics.bestEfforts),
        JSON.stringify(metrics.zones),
        JSON.stringify(metrics.gradeDistribution),
      ],
    );
    if ((streamUpdate.rowCount ?? 0) === 0) {
      throw new RecalcError("Actividad no encontrada.", 404);
    }

    const activityUpdate = await client.query(
      `update public.activities
          set ${setClause}
        where id = $1 and user_id = $2
        returning id`,
      [activityId, userId, ...columnsToUpdate.map((column) => patch[column])],
    );
    if ((activityUpdate.rowCount ?? 0) === 0) {
      throw new RecalcError("Actividad no encontrada.", 404);
    }
  });
}
