import type { AnalyticsSettings } from "@/lib/analytics/types";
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
