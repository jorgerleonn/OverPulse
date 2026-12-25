import type { StravaCsvActivity } from "@/lib/fit/strava-csv";
import type { GeoJsonLineString } from "@/lib/analytics/geo";
import type {
  AnalyticsSettings,
  ActivitySummaryMetrics,
  Bbox,
  BestEffort,
  GradeBucket,
  Split,
  StreamColumns,
  ZoneSummary,
} from "@/lib/analytics/types";

/* -------------------------------------------------------------------------- */
/* Protocolo Web Worker                                                       */
/* -------------------------------------------------------------------------- */

export interface WorkerInputFile {
  id: string;
  name: string;
  buffer: ArrayBuffer;
}

export interface WorkerRequest {
  type: "parse";
  files: WorkerInputFile[];
  settings: AnalyticsSettings;
  fallbackStartedAt?: string;
}

export type WorkerResponse =
  | { type: "discovered"; total: number }
  | { type: "progress"; index: number; total: number; name: string }
  | { type: "result"; result: ParsedActivityPayload }
  | { type: "row_error"; rowId: string; inputId: string; fileName: string; error: string }
  | { type: "done"; total: number; ok: number; failed: number }
  | { type: "fatal"; error: string };

/* -------------------------------------------------------------------------- */
/* Resultado canónico de una actividad lista para persistir                   */
/* -------------------------------------------------------------------------- */

export interface ParsedActivityPayload {
  /** Identificador único de fila dentro de la importación. */
  rowId: string;
  /** Archivo soltado por el usuario (para agrupar filas de un ZIP). */
  inputId: string;
  /** Ruta/nombre dentro del ZIP o nombre del archivo original. */
  fileName: string;
  /** Nombre seguro del .fit (sin .gz) para Storage. */
  baseName: string;
  archiveName: string | null;
  /** Bytes del .fit ya descomprimido (se guarda en el servidor al confirmar). */
  fitBytes: Uint8Array;
  fileHash: string;
  fileSize: number;

  name: string;
  sportType: string;
  startedAt: string;
  startedAtMs: number;
  timezone: string | null;

  summary: ActivitySummaryMetrics;
  streams: StreamColumns;
  splits: Split[];
  bestEfforts: BestEffort[];
  zones: ZoneSummary;
  gradeDistribution: GradeBucket[];
  bbox: Bbox | null;
  geojson: GeoJsonLineString | null;
  /** ID de Strava si procede del CSV de exportación (para deduplicar con API). */
  externalId: string | null;
  metadata: Record<string, unknown>;
  warnings: string[];
}

/* -------------------------------------------------------------------------- */
/* Expansión de archivos (ZIP / GZ / FIT)                                     */
/* -------------------------------------------------------------------------- */

export interface FitExpansionEntry {
  rowId: string;
  inputId: string;
  inputName: string;
  /** Ruta o nombre del .fit/.fit.gz dentro del ZIP (nombre visible). */
  fileName: string;
  /** Nombre del .fit descomprimido, sin rutas, para Storage. */
  baseName: string;
  archiveName: string | null;
  fitBytes: Uint8Array;
  csvMeta: StravaCsvActivity | null;
}

export interface FitExpansionError {
  rowId: string;
  inputId: string;
  inputName: string;
  fileName: string;
  error: string;
}

export interface FitExpansionResult {
  entries: FitExpansionEntry[];
  errors: FitExpansionError[];
}
