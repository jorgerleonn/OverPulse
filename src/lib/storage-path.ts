import path from "node:path";

/**
 * Resuelve `relativePath` dentro de `baseDir` impidiendo path traversal
 * (`..`, rutas absolutas, NUL, segmentos vacíos). Lanza si no es segura.
 */
export function resolveUnderBase(baseDir: string, relativePath: string): string {
  const raw = relativePath.trim();
  if (!raw || raw.includes("\0") || path.isAbsolute(raw)) {
    throw new Error("Ruta de archivo no válida.");
  }
  const normalized = raw.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("Ruta de archivo no válida.");
  }
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, normalized);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error("Ruta de archivo no válida.");
  }
  return resolved;
}

/** Ruta lógica de almacenamiento para el .fit original de una actividad. */
export function buildFitStoragePath(userId: string, activityId: string, fileName: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !/^[0-9a-f-]{36}$/i.test(activityId)) {
    throw new Error("Identificadores no válidos para la ruta de almacenamiento.");
  }
  if (!fileName || fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) {
    throw new Error("Nombre de archivo no válido.");
  }
  return `${userId}/${activityId}/${fileName}`;
}
