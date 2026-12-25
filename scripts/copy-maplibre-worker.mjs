import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * MapLibre GL JS v6 crea su worker como `new URL("./maplibre-gl-worker.mjs",
 * import.meta.url)`. Al empaquetarlo Turbopack, ese archivo hermano no existe
 * junto al chunk. Lo copiamos a `public/maplibre/` y la app llama a
 * `maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs")`.
 *
 * Se ejecuta automáticamente en `predev` y `prebuild`.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const destinationDir = resolve(root, "public", "maplibre");
const destination = resolve(destinationDir, "maplibre-gl-worker.mjs");

if (!existsSync(source)) {
  console.error(`[map-worker] No se encontró ${source}. Ejecuta npm install.`);
  process.exit(1);
}

mkdirSync(destinationDir, { recursive: true });
copyFileSync(source, destination);
console.log("[map-worker] Worker de MapLibre sincronizado en public/maplibre/maplibre-gl-worker.mjs");
