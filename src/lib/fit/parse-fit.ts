import { Decoder, Stream } from "@garmin/fitsdk";
import { buildLineStringGeoJson, computeBbox, type GeoJsonLineString } from "@/lib/analytics/geo";
import { computeActivityMetrics } from "@/lib/analytics/metrics";
import type {
  ActivitySummaryMetrics,
  AnalyticsSettings,
  Bbox,
  BestEffort,
  GradeBucket,
  Split,
  StreamColumns,
  ZoneSummary,
} from "@/lib/analytics/types";
import { normalizeFitMessages, type FitMessagesLike } from "@/lib/fit/normalize-fit";
import { defaultActivityName } from "@/lib/format";

/** Error de parsing FIT con mensaje apto para mostrar al usuario. */
export class FitParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FitParseError";
  }
}

export interface ParseFitContext {
  fileName?: string;
  archiveName?: string | null;
  nameHint?: string | null;
  sportHint?: string | null;
  fallbackStartedAt?: string;
  csvMatched?: boolean;
  stravaExportId?: string | null;
}

export interface ParsedFitCore {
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
  metadata: Record<string, unknown>;
  warnings: string[];
}

/**
 * Decodifica un .fit (ya descomprimido) con el SDK oficial de Garmin, lo
 * normaliza al esquema canónico y ejecuta el motor de métricas.
 *
 * Se usa `convertDateTimesToDates`, `convertTypesToStrings` y
 * `applyScaleAndOffset` para obtener valores legibles (Fechas, "running",
 * metros, m/s…). No exige CRC válido: si `checkIntegrity()` falla pero el
 * archivo se puede leer, se acepta con un aviso (exportaciones de terceros).
 */
export function parseFitBuffer(
  fitBytes: Uint8Array,
  settingsInput?: Partial<AnalyticsSettings> | null,
  context: ParseFitContext = {},
): ParsedFitCore {
  let messages: FitMessagesLike;
  let readErrors: unknown[] = [];
  let integrityOk = false;

  try {
    const stream = Stream.fromByteArray(fitBytes);
    if (!Decoder.isFIT(stream)) {
      throw new FitParseError(
        "El archivo no es un FIT válido (no se encontró la cabecera .FIT).",
      );
    }
    const decoder = new Decoder(stream);
    try {
      integrityOk = decoder.checkIntegrity();
    } catch {
      integrityOk = false;
    }
    const result = decoder.read({
      applyScaleAndOffset: true,
      convertDateTimesToDates: true,
      convertTypesToStrings: true,
      expandSubFields: true,
      expandComponents: true,
      mergeHeartRates: true,
      includeUnknownData: false,
      decodeMemoGlobs: false,
    });
    messages = result.messages as unknown as FitMessagesLike;
    readErrors = result.errors ?? [];
  } catch (error) {
    if (error instanceof FitParseError) throw error;
    const detail = error instanceof Error && error.message ? `: ${error.message}` : "";
    throw new FitParseError(`No se pudo leer el archivo FIT${detail}`);
  }

  const normalized = normalizeFitMessages(messages, {
    sportHint: context.sportHint,
    nameHint: context.nameHint,
    fallbackStartedAt: context.fallbackStartedAt,
  });

  if (normalized.points.length < 2) {
    const firstError =
      readErrors.length > 0 && readErrors[0] instanceof Error ? readErrors[0].message : null;
    throw new FitParseError(
      firstError
        ? `El FIT no contiene registros de actividad utilizables (${firstError}).`
        : "El FIT no contiene suficientes registros de actividad (mínimo 2).",
    );
  }

  const metrics = computeActivityMetrics(normalized.points, settingsInput);
  const columns = metrics.streams.columns;
  const geojson = buildLineStringGeoJson(columns.lat, columns.lon);
  const bbox = geojson ? computeBbox(columns.lat, columns.lon) : null;

  const warnings = [...normalized.warnings];
  if (!integrityOk) {
    warnings.push(
      "El FIT no supera la verificación de integridad CRC; se leyó en modo tolerante.",
    );
  }
  if (readErrors.length > 0) {
    warnings.push(`${readErrors.length} mensajes del FIT se leyeron con avisos.`);
  }

  const name = normalized.nameHint || defaultActivityName(normalized.sportType, normalized.startedAt);

  const metadata: Record<string, unknown> = {
    ...normalized.metadata,
    sourceFormat: "fit",
    originalFileName: context.fileName ?? null,
    archiveName: context.archiveName ?? null,
    fitIntegrityOk: integrityOk,
    fitReadErrors: readErrors.length,
    csvMatched: Boolean(context.csvMatched),
    stravaExportId: context.stravaExportId ?? null,
    sportHint: context.sportHint ?? null,
    importWarnings: warnings,
  };

  return {
    name,
    sportType: normalized.sportType,
    startedAt: normalized.startedAt,
    startedAtMs: normalized.startedAtMs,
    timezone: normalized.timezone,
    summary: metrics.summary,
    streams: columns,
    splits: metrics.splits,
    bestEfforts: metrics.bestEfforts,
    zones: metrics.zones,
    gradeDistribution: metrics.gradeDistribution,
    bbox,
    geojson,
    metadata,
    warnings,
  };
}
