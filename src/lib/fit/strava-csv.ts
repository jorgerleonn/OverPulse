/* --------------------------------------------------------------------------
 * Parser mínimo de CSV para `activities.csv` de la exportación de Strava.
 * Soporta comillas dobles, comas y saltos de línea dentro de campos, BOM y CRLF.
 * -------------------------------------------------------------------------- */

export interface StravaCsvActivity {
  id: string;
  name: string | null;
  sportType: string | null;
  date: string | null;
  filename: string | null;
}

export interface StravaCsvIndex {
  activities: StravaCsvActivity[];
  byId: Record<string, StravaCsvActivity>;
  byFilename: Record<string, StravaCsvActivity>;
}

/** Parsea texto CSV en filas de celdas (RFC 4180 básico). */
export function parseCsvRows(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeFilenameKey(value: string): string {
  return value.trim().replace(/\\/g, "/").toLowerCase();
}

const ID_HEADERS = new Set(["activity id", "id", "actividad id", "identificador"]);
const NAME_HEADERS = new Set(["activity name", "name", "nombre", "nombre de actividad"]);
const TYPE_HEADERS = new Set(["activity type", "type", "tipo", "tipo de actividad"]);
const DATE_HEADERS = new Set(["activity date", "date", "fecha", "fecha de actividad"]);
const FILENAME_HEADERS = new Set(["filename", "file name", "archivo", "nombre de archivo"]);

function findColumn(headers: string[], candidates: Set<string>): number {
  return headers.findIndex((header) => candidates.has(header));
}

/**
 * Indexa `activities.csv` de la exportación de Strava. Los IDs y los nombres
 * de archivo se normalizan para poder cruzar cada `.fit` del ZIP con su nombre
 * y tipo. Nunca lanza por filas incompletas.
 */
export function parseStravaActivitiesCsv(text: string): StravaCsvIndex {
  const empty: StravaCsvIndex = { activities: [], byId: {}, byFilename: {} };
  if (!text || !text.trim()) return empty;

  const rows = parseCsvRows(text);
  if (rows.length === 0) return empty;

  const header = rows[0].map(normalizeHeader);
  const headerMatches = header.filter(
    (cell) =>
      ID_HEADERS.has(cell) ||
      NAME_HEADERS.has(cell) ||
      TYPE_HEADERS.has(cell) ||
      DATE_HEADERS.has(cell) ||
      FILENAME_HEADERS.has(cell),
  ).length;
  // La primera columna de la exportación de Strava siempre es "Activity ID".
  // Sin ella, exigimos al menos dos cabeceras reconocidas para no confundir
  // una fila de datos sin cabecera con una cabecera.
  const looksLikeHeader = ID_HEADERS.has(header[0] ?? "") || headerMatches >= 2;

  let idIndex = looksLikeHeader ? findColumn(header, ID_HEADERS) : 0;
  const nameIndex = looksLikeHeader ? findColumn(header, NAME_HEADERS) : 2;
  const typeIndex = looksLikeHeader ? findColumn(header, TYPE_HEADERS) : 3;
  const dateIndex = looksLikeHeader ? findColumn(header, DATE_HEADERS) : 1;
  const filenameIndex = looksLikeHeader ? findColumn(header, FILENAME_HEADERS) : -1;
  if (idIndex < 0) idIndex = 0;

  const dataRows = looksLikeHeader ? rows.slice(1) : rows;
  const activities: StravaCsvActivity[] = [];
  const byId: Record<string, StravaCsvActivity> = {};
  const byFilename: Record<string, StravaCsvActivity> = {};

  for (const row of dataRows) {
    const id = (row[idIndex] ?? "").trim();
    if (!id) continue;
    const activity: StravaCsvActivity = {
      id,
      name: nameIndex >= 0 ? (row[nameIndex] ?? "").trim() || null : null,
      sportType: typeIndex >= 0 ? (row[typeIndex] ?? "").trim() || null : null,
      date: dateIndex >= 0 ? (row[dateIndex] ?? "").trim() || null : null,
      filename: filenameIndex >= 0 ? (row[filenameIndex] ?? "").trim() || null : null,
    };
    activities.push(activity);
    byId[id.toLowerCase()] = activity;

    if (activity.filename) {
      const full = normalizeFilenameKey(activity.filename);
      const base = full.split("/").pop() ?? full;
      byFilename[full] = activity;
      byFilename[base] = activity;
      byFilename[base.replace(/\.gz$/, "")] = activity;
      byFilename[base.replace(/\.fit(\.gz)?$/, "")] = activity;
    }
    byFilename[`${id}.fit`] = activity;
    byFilename[`${id}.fit.gz`] = activity;
  }

  return { activities, byId, byFilename };
}

/** Busca metadatos de Strava para un .fit del ZIP por ID o por nombre. */
export function lookupStravaCsvMeta(
  index: StravaCsvIndex | null,
  fileName: string,
  stem: string,
): StravaCsvActivity | null {
  if (!index) return null;
  const idMatch = index.byId[stem.toLowerCase()];
  if (idMatch) return idMatch;

  const full = normalizeFilenameKey(fileName);
  const base = full.split("/").pop() ?? full;
  const candidates = [
    full,
    base,
    base.replace(/\.gz$/, ""),
    `${stem.toLowerCase()}.fit`,
    `${stem.toLowerCase()}.fit.gz`,
    stem.toLowerCase(),
  ];
  for (const key of candidates) {
    const match = index.byFilename[key];
    if (match) return match;
  }
  return null;
}
