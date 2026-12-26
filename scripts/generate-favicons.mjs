#!/usr/bin/env node
/**
 * Genera los favicons e iconos de app a partir de `public/brand/overpulse-mark.svg`.
 * Requiere `sharp` (dependencia de Next.js) y es idempotente:
 *   node scripts/generate-favicons.mjs
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svgPath = path.join(root, "public", "brand", "overpulse-mark.svg");
const svg = await readFile(svgPath);

async function renderPng(size) {
  return sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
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
await copyFile(svgPath, path.join(root, "src", "app", "icon.svg"));

await writeFile(path.join(root, "src", "app", "apple-icon.png"), await renderPng(180));

for (const size of [192, 512]) {
  await writeFile(path.join(brandDir, `overpulse-mark-${size}.png`), await renderPng(size));
}

const icoSizes = [16, 32, 48, 64];
const icoPngs = [];
for (const size of icoSizes) {
  icoPngs.push({ size, buffer: await renderPng(size) });
}
await writeFile(path.join(root, "src", "app", "favicon.ico"), buildIco(icoPngs));

console.log("Favicons e iconos generados en src/app/ y public/brand/");
