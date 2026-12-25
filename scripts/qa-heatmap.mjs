import { chromium } from "playwright-core";
import { statSync } from "node:fs";
import { join } from "node:path";

const artifactDir = join(process.env.LOCALAPPDATA, "Temp", "opencode", "overpulse-qa");
const executablePath = join(
  process.env.LOCALAPPDATA,
  "ms-playwright",
  "chromium-1260",
  "chrome-win64",
  "chrome.exe",
);
const browser = await chromium.launch({ headless: true, executablePath, args: ["--no-sandbox"] });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: "dark",
  locale: "es-ES",
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
const pageErrors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
const results = {};

const isHeatmapApi = (response) => response.url().includes("/api/heatmap") && response.request().method() === "GET";

try {
  const firstApi = page.waitForResponse(isHeatmapApi, { timeout: 90000 });
  await page.goto("http://localhost:3000/heatmap", { waitUntil: "domcontentloaded", timeout: 120000 });
  const firstResponse = await firstApi;
  const firstJson = await firstResponse.json();
  results.initialStatus = firstResponse.status();
  results.initialFeatures = firstJson.features?.length ?? 0;
  results.initialUrl = firstResponse.url().replace("http://localhost:3000", "").slice(0, 220);

  await page.getByRole("heading", { name: "Mapa de calor", exact: true }).waitFor({ timeout: 30000 });
  await page.locator(".maplibregl-canvas").waitFor({ timeout: 60000 });
  await page.waitForTimeout(4500);
  results.canvasVisible = await page.locator(".maplibregl-canvas").isVisible();
  results.tracksPressed = await page.getByRole("button", { name: /Trazados/ }).getAttribute("aria-pressed");
  results.mapControls = await page.locator(".maplibregl-ctrl").count();
  results.routeCountText = await page.getByText(/rutas dibujadas/i).innerText().catch(() => "");
  await page.screenshot({ path: join(artifactDir, "heatmap-tracks.png") });

  // Exportar PNG
  try {
    const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: /Exportar PNG/i }).click();
    const download = await downloadPromise;
    const suggested = download.suggestedFilename();
    const savePath = join(artifactDir, suggested);
    await download.saveAs(savePath);
    const size = statSync(savePath).size;
    results.exportPng = { suggested, size, path: savePath };
  } catch (error) {
    results.exportPngError = String(error);
  }

  // Modo densidad
  await page.getByRole("button", { name: /Densidad/ }).click();
  await page.waitForTimeout(2000);
  results.densityPressed = await page.getByRole("button", { name: /Densidad/ }).getAttribute("aria-pressed");
  results.hasRadiusControl = await page.getByText("Radio del heatmap", { exact: true }).isVisible();
  await page.screenshot({ path: join(artifactDir, "heatmap-density.png") });

  // Volver a trazados, paleta cian y "solo zona visible" off
  await page.getByRole("button", { name: /Trazados/ }).click();
  await page.getByRole("button", { name: "Cian", exact: true }).click();
  await page.waitForTimeout(500);
  results.cyanPressed = await page.getByRole("button", { name: "Cian", exact: true }).getAttribute("aria-pressed");

  const allApiPromise = page.waitForResponse(isHeatmapApi, { timeout: 30000 });
  await page.locator("#heat-only-visible").click();
  const allResponse = await allApiPromise;
  const allJson = await allResponse.json();
  results.allVisibleStatus = allResponse.status();
  results.allVisibleFeatures = allJson.features?.length ?? 0;
  results.allVisibleUrl = allResponse.url().replace("http://localhost:3000", "").slice(0, 220);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(artifactDir, "heatmap-tracks-all-cyan.png") });

  // Filtro distancia mínima 15 km
  const filterApiPromise = page.waitForResponse(isHeatmapApi, { timeout: 30000 });
  await page.getByLabel("Dist. mín. (km)").fill("15");
  const filterResponse = await filterApiPromise;
  const filterJson = await filterResponse.json();
  results.filterStatus = filterResponse.status();
  results.filterFeatures = filterJson.features?.length ?? 0;
  results.filterAllAbove15 = (filterJson.features ?? []).every((f) => f.properties.distance_m >= 15000);
  await page.waitForTimeout(1200);
  results.afterFilterCountText = await page.getByText(/rutas dibujadas/i).innerText().catch(() => "");
  await page.screenshot({ path: join(artifactDir, "heatmap-filtered.png") });

  // Limpiar filtros
  await page.getByRole("button", { name: /Limpiar filtros/i }).click();
  await page.waitForTimeout(1300);
  results.afterClearMinDist = await page.getByLabel("Dist. mín. (km)").inputValue();
  results.onlyVisibleAfterClear = await page.locator("#heat-only-visible").getAttribute("data-state");
} catch (error) {
  results.error = String(error);
  await page.screenshot({ path: join(artifactDir, "heatmap-error.png") }).catch(() => {});
}

results.consoleErrors = errors.slice(0, 12);
results.pageErrors = pageErrors.slice(0, 12);
await browser.close();
console.log(JSON.stringify(results, null, 2));
