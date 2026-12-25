import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveUnderBase } from "@/lib/storage-path";

/**
 * Directorio local donde el servidor guarda los `.fit` originales.
 * Configurable con `FIT_STORAGE_DIR`; por defecto `./data/fits`.
 */
export function getFitStorageDir(): string {
  const configured = process.env.FIT_STORAGE_DIR?.trim();
  return path.resolve(/*turbopackIgnore: true*/ configured || path.join(process.cwd(), "data", "fits"));
}

export function resolveFitStoragePath(relativePath: string): string {
  return resolveUnderBase(getFitStorageDir(), relativePath);
}

/** Escribe el archivo sin sobrescribir (la ruta incluye un activityId único). */
export async function writeStoredFit(relativePath: string, bytes: Uint8Array): Promise<void> {
  const target = resolveFitStoragePath(relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: "wx" });
}

/** Lee el archivo o devuelve `null` si ya no existe. */
export async function readStoredFit(relativePath: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveFitStoragePath(relativePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Borra best-effort (limpieza tras error o duplicado). */
export async function deleteStoredFit(relativePath: string): Promise<void> {
  try {
    await rm(resolveFitStoragePath(relativePath), { force: true });
  } catch {
    // limpieza best-effort
  }
}
