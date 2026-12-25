import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalyticsSettings } from "@/lib/analytics/types";
import { sanitizeFileName } from "@/lib/format";
import type {
  ParsedActivityPayload,
  WorkerInputFile,
  WorkerRequest,
  WorkerResponse,
} from "@/lib/fit/types";

export * from "@/lib/fit/dedup";

/* -------------------------------------------------------------------------- */
/* Ejecución del Web Worker                                                   */
/* -------------------------------------------------------------------------- */

export class ImportCancelledError extends Error {
  constructor(message = "Importación cancelada") {
    super(message);
    this.name = "ImportCancelledError";
  }
}

export interface FitRowError {
  rowId: string;
  inputId: string;
  fileName: string;
  error: string;
}

export interface ParsingCallbacks {
  onDiscovered?: (total: number) => void;
  onProgress?: (update: { processed: number; total: number; currentName: string }) => void;
  onResult?: (result: ParsedActivityPayload) => void;
  onRowError?: (error: FitRowError) => void;
}

export interface ParsingOutcome {
  results: ParsedActivityPayload[];
  errors: FitRowError[];
  fatal: string | null;
}

function newInputId(index: number): string {
  return `in_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Lanza el Web Worker con los archivos soltados y resuelve cuando termina el
 * lote. Los buffers se transfieren (sin copia) al worker. Soporta cancelación
 * con `AbortSignal` (termina el worker y rechaza con ImportCancelledError).
 */
export async function runFitParsing(
  files: File[],
  settings: AnalyticsSettings,
  callbacks: ParsingCallbacks = {},
  signal?: AbortSignal,
): Promise<ParsingOutcome> {
  if (signal?.aborted) throw new ImportCancelledError();

  const inputs: WorkerInputFile[] = [];
  const preErrors: FitRowError[] = [];
  for (let i = 0; i < files.length; i += 1) {
    if (signal?.aborted) throw new ImportCancelledError();
    const file = files[i];
    try {
      const buffer = await file.arrayBuffer();
      inputs.push({ id: newInputId(i), name: file.name, buffer });
    } catch {
      const readError: FitRowError = {
        rowId: `${newInputId(i)}:read`,
        inputId: "",
        fileName: file.name,
        error: "No se pudo leer el archivo desde el disco.",
      };
      preErrors.push(readError);
      callbacks.onRowError?.(readError);
    }
  }

  if (inputs.length === 0) {
    return { results: [], errors: preErrors, fatal: null };
  }

  if (typeof Worker === "undefined") {
    return {
      results: [],
      errors: [],
      fatal: "Este navegador no soporta Web Workers; no se pueden procesar los archivos.",
    };
  }

  return new Promise<ParsingOutcome>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./fit.worker.ts", import.meta.url), { type: "module" });
    } catch {
      resolve({
        results: [],
        errors: [],
        fatal: "No se pudo iniciar el Web Worker de ingesta (revisa la política CSP).",
      });
      return;
    }

    const results: ParsedActivityPayload[] = [];
    const errors: FitRowError[] = [];
    let fatal: string | null = null;
    let settled = false;

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      signal?.removeEventListener("abort", handleAbort);
      reject(new ImportCancelledError());
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      signal?.removeEventListener("abort", handleAbort);
      resolve({ results, errors: [...preErrors, ...errors], fatal });
    };

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (!message) return;
      switch (message.type) {
        case "discovered":
          callbacks.onDiscovered?.(message.total);
          break;
        case "progress":
          callbacks.onProgress?.({
            processed: message.index,
            total: message.total,
            currentName: message.name,
          });
          break;
        case "result":
          results.push(message.result);
          callbacks.onResult?.(message.result);
          break;
        case "row_error": {
          const rowError: FitRowError = {
            rowId: message.rowId,
            inputId: message.inputId,
            fileName: message.fileName,
            error: message.error,
          };
          errors.push(rowError);
          callbacks.onRowError?.(rowError);
          break;
        }
        case "done":
          finish();
          break;
        case "fatal":
          fatal = message.error;
          finish();
          break;
      }
    };

    worker.onerror = (event) => {
      fatal = event.message || "Error inesperado en el Web Worker de ingesta.";
      finish();
    };

    signal?.addEventListener("abort", handleAbort, { once: true });

    const request: WorkerRequest = {
      type: "parse",
      files: inputs,
      settings,
      fallbackStartedAt: new Date().toISOString(),
    };

    try {
      worker.postMessage(
        request,
        inputs.map((input) => input.buffer),
      );
    } catch {
      fatal = "No se pudieron enviar los archivos al Web Worker.";
      finish();
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Guardado en Supabase + Storage                                             */
/* -------------------------------------------------------------------------- */

export interface SaveResult {
  status: "saved" | "duplicate";
  activityId?: string;
  message?: string;
}

function roundNullable(value: number | null | undefined, digits = 1): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function ensureFitFileName(baseName: string): string {
  const safe = sanitizeFileName(baseName.replace(/\.gz$/i, ""));
  return /\.fit$/i.test(safe) ? safe : `${safe}.fit`;
}

function isUniqueViolation(error: { code?: string | null; message?: string | null }): boolean {
  if (error.code === "23505") return true;
  return /duplicate key|unique constraint/i.test(error.message ?? "");
}

/**
 * Sube el .fit original al bucket privado `raw-fits` en
 * `{user_id}/{activity_id}/{filename}`, inserta `activities` y
 * `activity_streams`, y calcula las geometrías con la RPC PostGIS.
 *
 * Ante cualquier fallo hace limpieza best-effort (borra la fila y el objeto
 * subido) para no dejar huérfanos. Una violación de unicidad (carrera con
 * otra pestaña) se devuelve como `duplicate`.
 */
export async function saveParsedActivity(
  supabase: SupabaseClient,
  userId: string,
  payload: ParsedActivityPayload,
): Promise<SaveResult> {
  const activityId = crypto.randomUUID();
  const storagePath = `${userId}/${activityId}/${ensureFitFileName(payload.baseName)}`;
  const bytes = new Uint8Array(payload.fitBytes);
  const blob = new Blob([bytes], { type: "application/octet-stream" });

  const upload = await supabase.storage.from("raw-fits").upload(storagePath, blob, {
    contentType: "application/octet-stream",
    upsert: false,
  });
  if (upload.error) {
    throw new Error(`No se pudo subir el FIT original: ${upload.error.message}`);
  }

  let activityInserted = false;

  const cleanup = async (removeRow: boolean) => {
    if (removeRow && activityInserted) {
      try {
        await supabase.from("activities").delete().eq("id", activityId);
      } catch {
        // limpieza best-effort
      }
    }
    try {
      await supabase.storage.from("raw-fits").remove([storagePath]);
    } catch {
      // limpieza best-effort
    }
  };

  try {
    const summary = payload.summary;
    const activityRow = {
      id: activityId,
      user_id: userId,
      source: "fit",
      external_id: payload.externalId,
      file_hash: payload.fileHash,
      name: payload.name,
      sport_type: payload.sportType,
      started_at: new Date(payload.startedAtMs).toISOString(),
      timezone: payload.timezone,
      elapsed_time_s: Math.max(0, Math.round(summary.elapsedTimeS)),
      moving_time_s: Math.max(0, Math.round(summary.movingTimeS)),
      distance_m: roundNullable(summary.distanceM, 1) ?? 0,
      elevation_gain_m: roundNullable(summary.elevationGainM, 1) ?? 0,
      elevation_loss_m: roundNullable(summary.elevationLossM, 1) ?? 0,
      min_elev_m: roundNullable(summary.minElevM, 1),
      max_elev_m: roundNullable(summary.maxElevM, 1),
      avg_pace_s_km: roundNullable(summary.avgPaceSPerKm, 1),
      avg_gap_s_km: roundNullable(summary.avgGapSPerKm, 1),
      avg_hr: roundNullable(summary.avgHr, 1),
      max_hr: roundNullable(summary.maxHr, 1),
      avg_cadence_spm: roundNullable(summary.avgCadence, 1),
      avg_power_w: roundNullable(summary.avgPower, 1),
      avg_stride_m: roundNullable(summary.avgStrideM, 2),
      trimp: roundNullable(summary.trimp, 1),
      rtss: roundNullable(summary.rtss, 1),
      aerobic_decoupling_pct: roundNullable(summary.aerobicDecouplingPct, 2),
      bbox: payload.geojson ? payload.bbox : null,
      storage_path: storagePath,
      metadata: {
        ...payload.metadata,
        notes: "",
        importedAt: new Date().toISOString(),
      },
    };

    const { error: insertError } = await supabase.from("activities").insert(activityRow);
    if (insertError) {
      if (isUniqueViolation(insertError)) {
        await cleanup(false);
        return {
          status: "duplicate",
          message: "La actividad ya existía (coincidencia de hash, ID o inicio/distancia).",
        };
      }
      throw new Error(`No se pudo guardar la actividad: ${insertError.message}`);
    }
    activityInserted = true;

    const streamRow = {
      activity_id: activityId,
      user_id: userId,
      points_json: payload.streams,
      splits_km: payload.splits,
      best_efforts: payload.bestEfforts,
      zones: payload.zones,
      grade_distribution: payload.gradeDistribution,
    };
    const { error: streamError } = await supabase.from("activity_streams").insert(streamRow);
    if (streamError) {
      throw new Error(`No se pudieron guardar los streams: ${streamError.message}`);
    }

    if (payload.geojson) {
      const { data: geometryOk, error: geometryError } = await supabase.rpc(
        "set_activity_geometry",
        {
          p_activity_id: activityId,
          p_geojson: payload.geojson,
          p_tolerance: 0.0001,
        },
      );
      if (geometryError) {
        throw new Error(`No se pudo guardar la geometría: ${geometryError.message}`);
      }
      if (geometryOk === false) {
        throw new Error("La geometría no se pudo asociar a la actividad recién creada.");
      }
    }

    return { status: "saved", activityId };
  } catch (error) {
    await cleanup(true);
    throw error instanceof Error ? error : new Error("Error inesperado al guardar la actividad.");
  }
}
