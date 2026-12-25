/**
 * Web Worker de ingesta: descomprime (.zip / .fit.gz), parsea con el SDK FIT
 * de Garmin y ejecuta el motor de métricas sin bloquear el hilo principal ni
 * enviar el binario a funciones serverless.
 *
 * Responde al protocolo `WorkerRequest` / `WorkerResponse` de
 * `@/lib/fit/types`.
 */
import { expandInputFiles } from "@/lib/fit/archive";
import { sha256Hex } from "@/lib/fit/hash";
import { FitParseError, parseFitBuffer } from "@/lib/fit/parse-fit";
import type { ParsedActivityPayload, WorkerRequest, WorkerResponse } from "@/lib/fit/types";

interface WorkerScope {
  postMessage: (message: WorkerResponse) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
}

const scope = self as unknown as WorkerScope;

function post(message: WorkerResponse): void {
  scope.postMessage(message);
}

function describeError(error: unknown): string {
  if (error instanceof FitParseError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Error inesperado al procesar el archivo.";
}

async function handleParse(request: WorkerRequest): Promise<void> {
  const { entries, errors } = expandInputFiles(request.files);
  const total = entries.length + errors.length;
  post({ type: "discovered", total });

  let completed = 0;
  let ok = 0;
  let failed = 0;

  for (const error of errors) {
    post({
      type: "row_error",
      rowId: error.rowId,
      inputId: error.inputId,
      fileName: error.fileName,
      error: error.error,
    });
    failed += 1;
    completed += 1;
    post({ type: "progress", index: completed, total, name: error.fileName });
  }

  const fallbackStartedAt = request.fallbackStartedAt ?? new Date().toISOString();

  for (const entry of entries) {
    const displayName = entry.archiveName
      ? `${entry.archiveName} › ${entry.fileName}`
      : entry.fileName;

    post({ type: "progress", index: completed, total, name: displayName });

    try {
      const fileHash = await sha256Hex(entry.fitBytes);
      const meta = entry.csvMeta;
      const core = parseFitBuffer(entry.fitBytes, request.settings, {
        fileName: entry.fileName,
        archiveName: entry.archiveName,
        nameHint: meta?.name ?? null,
        sportHint: meta?.sportType ?? null,
        fallbackStartedAt,
        csvMatched: Boolean(meta),
        stravaExportId: meta?.id ?? null,
      });

      const payload: ParsedActivityPayload = {
        rowId: entry.rowId,
        inputId: entry.inputId,
        fileName: entry.fileName,
        baseName: entry.baseName,
        archiveName: entry.archiveName,
        fitBytes: entry.fitBytes,
        fileHash,
        fileSize: entry.fitBytes.byteLength,
        name: core.name,
        sportType: core.sportType,
        startedAt: core.startedAt,
        startedAtMs: core.startedAtMs,
        timezone: core.timezone,
        summary: core.summary,
        streams: core.streams,
        splits: core.splits,
        bestEfforts: core.bestEfforts,
        zones: core.zones,
        gradeDistribution: core.gradeDistribution,
        bbox: core.bbox,
        geojson: core.geojson,
        externalId: meta?.id && /^\d+$/.test(meta.id) ? meta.id : null,
        metadata: core.metadata,
        warnings: core.warnings,
      };

      post({ type: "result", result: payload });
      ok += 1;
    } catch (error) {
      post({
        type: "row_error",
        rowId: entry.rowId,
        inputId: entry.inputId,
        fileName: entry.fileName,
        error: describeError(error),
      });
      failed += 1;
    }

    completed += 1;
    post({ type: "progress", index: completed, total, name: displayName });
  }

  post({ type: "done", total, ok, failed });
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (!request || request.type !== "parse") return;
  void handleParse(request).catch((error: unknown) => {
    post({ type: "fatal", error: describeError(error) });
  });
};
