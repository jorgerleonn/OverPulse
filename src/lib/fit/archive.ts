import { gunzipSync, strFromU8, unzipSync } from "fflate";
import { lookupStravaCsvMeta, parseStravaActivitiesCsv, type StravaCsvIndex } from "@/lib/fit/strava-csv";
import type {
  FitExpansionEntry,
  FitExpansionError,
  FitExpansionResult,
  WorkerInputFile,
} from "@/lib/fit/types";

function baseNameOf(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop() ?? path;
}

/** Quita la capa .gz para obtener el nombre del .fit. */
function displayFitBaseName(fileName: string): string {
  return baseNameOf(fileName).replace(/\.gz$/i, "");
}

function isFitEntry(path: string): boolean {
  if (!path || path.endsWith("/") || path.endsWith("\\")) return false;
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "__MACOSX" || segment.startsWith("._"))) return false;
  const lower = normalized.toLowerCase();
  return lower.endsWith(".fit") || lower.endsWith(".fit.gz");
}

function isActivitiesCsv(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  if (normalized.includes("__macosx")) return false;
  return normalized === "activities.csv" || normalized.endsWith("/activities.csv");
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return `${fallback} (${error.message})`;
  return fallback;
}

function makeError(
  input: WorkerInputFile,
  fileName: string,
  error: string,
  suffix = "error",
): FitExpansionError {
  return {
    rowId: `${input.id}:${suffix}`,
    inputId: input.id,
    inputName: input.name,
    fileName,
    error,
  };
}

/* -------------------------------------------------------------------------- */
/* Entrada individual                                                         */
/* -------------------------------------------------------------------------- */

function expandZip(input: WorkerInputFile): {
  entries: FitExpansionEntry[];
  errors: FitExpansionError[];
} {
  const entries: FitExpansionEntry[] = [];
  const errors: FitExpansionError[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(input.buffer));
  } catch (error) {
    return {
      entries,
      errors: [makeError(input, input.name, errorMessage(error, "No se pudo leer el ZIP"))],
    };
  }

  const paths = Object.keys(files).sort();

  let csvIndex: StravaCsvIndex | null = null;
  const csvPath = paths.find(isActivitiesCsv);
  if (csvPath) {
    try {
      csvIndex = parseStravaActivitiesCsv(strFromU8(files[csvPath]));
    } catch {
      csvIndex = null;
    }
  }

  let order = 0;
  for (const path of paths) {
    if (!isFitEntry(path)) continue;
    const slot = order;
    order += 1;
    const normalizedPath = path.replace(/\\/g, "/");
    const lower = normalizedPath.toLowerCase();
    try {
      const raw = files[path];
      const fitBytes = copyBytes(lower.endsWith(".gz") ? gunzipSync(raw) : raw);
      const fileName = normalizedPath;
      const baseName = displayFitBaseName(normalizedPath);
      const stem = baseName.replace(/\.fit$/i, "");
      const csvMeta = lookupStravaCsvMeta(csvIndex, fileName, stem);
      entries.push({
        rowId: `${input.id}:${slot}`,
        inputId: input.id,
        inputName: input.name,
        fileName,
        baseName,
        archiveName: input.name,
        fitBytes,
        csvMeta,
      });
    } catch (error) {
      errors.push({
        rowId: `${input.id}:${slot}`,
        inputId: input.id,
        inputName: input.name,
        fileName: normalizedPath,
        error: errorMessage(error, "No se pudo descomprimir el .fit.gz del ZIP"),
      });
    }
  }

  if (entries.length === 0 && errors.length === 0) {
    errors.push(
      makeError(input, input.name, "El ZIP no contiene archivos .fit ni .fit.gz."),
    );
  }
  return { entries, errors };
}

function expandSingle(input: WorkerInputFile): {
  entries: FitExpansionEntry[];
  errors: FitExpansionError[];
} {
  const lower = input.name.toLowerCase();
  try {
    if (lower.endsWith(".gz")) {
      const bytes = new Uint8Array(input.buffer);
      const fitBytes = copyBytes(gunzipSync(bytes));
      const baseName = displayFitBaseName(input.name);
      if (!baseName.toLowerCase().endsWith(".fit")) {
        return {
          entries: [],
          errors: [
            makeError(input, input.name, "El archivo GZip no contiene un archivo .fit."),
          ],
        };
      }
      return {
        entries: [
          {
            rowId: `${input.id}:0`,
            inputId: input.id,
            inputName: input.name,
            fileName: input.name,
            baseName,
            archiveName: null,
            fitBytes,
            csvMeta: null,
          },
        ],
        errors: [],
      };
    }

    if (lower.endsWith(".fit")) {
      return {
        entries: [
          {
            rowId: `${input.id}:0`,
            inputId: input.id,
            inputName: input.name,
            fileName: input.name,
            baseName: baseNameOf(input.name),
            archiveName: null,
            fitBytes: copyBytes(new Uint8Array(input.buffer)),
            csvMeta: null,
          },
        ],
        errors: [],
      };
    }

    return {
      entries: [],
      errors: [
        makeError(
          input,
          input.name,
          "Formato no soportado. Arrastra archivos .fit, .fit.gz o el .zip oficial de Strava.",
        ),
      ],
    };
  } catch (error) {
    return {
      entries: [],
      errors: [
        makeError(input, input.name, errorMessage(error, "No se pudo descomprimir el GZip")),
      ],
    };
  }
}

/**
 * Expande los archivos soltados a una lista de .fit descomprimidos. Nunca
 * lanza: los fallos por archivo se devuelven como `errors` para que la UI los
 * muestre junto al resto de la vista previa.
 */
export function expandInputFiles(files: WorkerInputFile[]): FitExpansionResult {
  const entries: FitExpansionEntry[] = [];
  const errors: FitExpansionError[] = [];

  for (const input of files) {
    const lower = input.name.toLowerCase();
    try {
      const result = lower.endsWith(".zip") ? expandZip(input) : expandSingle(input);
      entries.push(...result.entries);
      errors.push(...result.errors);
    } catch (error) {
      errors.push(makeError(input, input.name, errorMessage(error, "No se pudo leer el archivo")));
    }
  }

  return { entries, errors };
}
