#!/usr/bin/env node
/**
 * Genera favicons e iconos de OverPulse a partir de `public/favicon.jpeg`
 * (logo cuadrado 2048×2048). El símbolo circular se recorta sin el texto para
 * favicons pequeños; el logo completo se exporta como `overpulse-logo.png`.
 *
 * Requiere `sharp` (dependencia de Next.js). Es idempotente:
 *   node scripts/generate-favicons.mjs
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "public", "favicon.jpeg");

try {
  await stat(sourcePath);
} catch {
  console.error("No existe public/favicon.jpeg (logo fuente 2048×2048).");
  process.exit(1);
}

/**
 * Recorte cuadrado del símbolo (arco + pulso) del logo de 2048×2048,
 * justo antes del texto OVERPULSE (que empieza en y≈1335).
 */
const SYMBOL_CROP = { left: 581, top: 440, width: 885, height: 885 };

async function renderSymbol(size) {
  return sharp(sourcePath)
    .extract(SYMBOL_CROP)
    .resize(size, size, { fit: "cover" })
    // RGBA explícito: el decodificador de ICO de Next/Turbopack exige alfa.
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** ICO con entradas PNG (soportado por navegadores modernos y Windows). */
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);

  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, buffer } of pngs) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...entries, ...pngs.map((item) => item.buffer)]);
}

const brandDir = path.join(root, "public", "brand");
await mkdir(brandDir, { recursive: true });

// Iconos de Next.js (app router): favicon.ico, icon.png y apple-icon.png.
await writeFile(path.join(root, "src", "app", "icon.png"), await renderSymbol(512));
await writeFile(path.join(root, "src", "app", "apple-icon.png"), await renderSymbol(180));

const icoPngs = [];
for (const size of [16, 32, 48, 64]) {
  icoPngs.push({ size, buffer: await renderSymbol(size) });
}
await writeFile(path.join(root, "src", "app", "favicon.ico"), buildIco(icoPngs));

// Assets de marca reutilizables.
await writeFile(path.join(brandDir, "overpulse-symbol.png"), await renderSymbol(256));
await sharp(sourcePath)
  .resize(768, 768, { fit: "cover" })
  .png({ compressionLevel: 9 })
  .toFile(path.join(brandDir, "overpulse-logo.png"));

console.log("Favicons e iconos generados desde public/favicon.jpeg");
