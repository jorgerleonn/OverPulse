import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const baseUrl = process.env.QA_BASE_URL ?? "http://localhost:3000";
const artifactDir =
  process.env.QA_ARTIFACT_DIR ??
  join(process.env.LOCALAPPDATA ?? process.env.TEMP ?? ".", "Temp", "opencode", "overpulse-qa");
mkdirSync(artifactDir, { recursive: true });

function findExecutable() {
  const candidates = [
    process.env.QA_CHROME_PATH,
    join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright",
      "chromium-1260",
      "chrome-win64",
      "chrome.exe",
    ),
    join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright",
      "chromium_headless_shell-1260",
      "chrome-headless-shell-win64",
      "chrome-headless-shell.exe",
    ),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const executablePath = findExecutable();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1100 },
  colorScheme: "dark",
  locale: "es-ES",
});
const page = await context.newPage();

const consoleErrors = [];
const pageErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => pageErrors.push(error.message));

async function goto(path, waitUntil = "domcontentloaded") {
  const response = await page.goto(`${baseUrl}${path}`, { waitUntil, timeout: 90_000 });
  return response?.status() ?? 0;
}

const results = {};

/* ----------------------------- Import page ----------------------------- */
try {
  const status = await goto("/import", "networkidle");
  results.importStatus = status;
  await page.getByRole("button", { name: /Probar con demo-run\.fit/i }).click();
  await page.getByText("Listas para guardar").first().waitFor({ timeout: 60_000 });
  await page.getByText("Nueva", { exact: true }).first().waitFor({ timeout: 20_000 });
  const saveButton = page.getByRole("button", { name: /Guardar 1 actividad/i });
  results.importSaveDisabledInDemo = await saveButton.isDisabled();
  results.importDemoWarning = await page.getByText(/Modo demo: revisión completa/i).isVisible();
  results.importBodySnippet = (await page.locator("main").innerText()).slice(0, 900);
  await page.screenshot({ path: join(artifactDir, "import-review.png"), fullPage: false });
  // Descartar para volver al estado inicial
  await page.getByRole("button", { name: /Descartar/i }).click();
  await page.getByRole("button", { name: /Seleccionar archivos/i }).waitFor({ timeout: 10_000 });
  results.importResetOk = true;
} catch (error) {
  results.importError = String(error);
  await page.screenshot({ path: join(artifactDir, "import-error.png"), fullPage: false }).catch(() => {});
}

/* ---------------------------- Activity detail -------------------------- */
try {
  const status = await goto("/activities/demo-0060", "domcontentloaded");
  results.detailStatus = status;
  await page.getByText("Mapa de ruta", { exact: true }).waitFor({ timeout: 30_000 });
  await page.locator(".maplibregl-canvas").waitFor({ timeout: 60_000 });
  await page.locator(".maplibregl-canvas").waitFor({ state: "visible", timeout: 20_000 });
  await page.locator("#activity-line").count().catch(() => 0);
  await page.waitForTimeout(5000);
  results.detailCanvases = await page.locator("canvas").count();
  results.detailMapLoaded = await page.locator(".maplibregl-canvas").isVisible();
  results.detailMapControls = await page.locator(".maplibregl-ctrl").count();
  results.detailLoadingOverlay = await page.getByText("Cargando mapa…").isVisible().catch(() => false);
  results.detailMapError = await page.getByText("No se pudo cargar el mapa base").isVisible().catch(() => false);
  results.detailSplitsHeading = await page.getByText(/Splits por km/i).first().isVisible();
  results.detailBestEfforts = await page.getByText("Best efforts", { exact: true }).isVisible();
  results.detailTitle = await page.locator("h1").innerText();
  await page.screenshot({ path: join(artifactDir, "activity-detail.png"), fullPage: true });
  await page.screenshot({ path: join(artifactDir, "activity-detail-viewport.png"), fullPage: false });

  // Cambiar métrica del mapa a FC
  await page.getByRole("button", { name: "FC", exact: true }).click();
  await page.waitForTimeout(800);
  results.detailMetricPressed = await page
    .getByRole("button", { name: "FC", exact: true })
    .getAttribute("aria-pressed");
  results.detailLegendFc = await page.getByText("Frecuencia cardíaca", { exact: false }).last().isVisible();
  await page.screenshot({ path: join(artifactDir, "activity-detail-fc.png"), fullPage: false });

  // Hover sobre la gráfica para verificar el readout sincronizado y el tooltip
  const chartCanvas = page.locator("canvas").last();
  await chartCanvas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const chartBox = await chartCanvas.boundingBox();
  if (chartBox) {
    await page.mouse.move(chartBox.x + chartBox.width * 0.55, chartBox.y + chartBox.height * 0.4);
    await page.waitForTimeout(800);
    results.detailHoverReadoutVisible = await page
      .getByText("pend", { exact: true })
      .isVisible()
      .catch(() => false);
    results.detailTooltipVisible = await page
      .locator(".op-tooltip")
      .first()
      .isVisible()
      .catch(() => false);
    await page.screenshot({ path: join(artifactDir, "activity-detail-hover.png"), fullPage: false });
  }
  await page.mouse.move(20, 20);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);

  // Edición en modo demo
  await page.getByRole("button", { name: /^Editar$/ }).click();
  await page.getByLabel("Nombre").fill("Rodaje QA · El Retiro");
  await page.getByLabel("Notas").fill("Nota creada por la prueba automática.");
  await page.getByRole("button", { name: /Guardar cambios/i }).click();
  await page.waitForTimeout(600);
  results.detailEditedTitle = await page.locator("h1").innerText();
  results.detailNotesVisible = await page.getByText("Nota creada por la prueba automática.").isVisible();
  results.detailDownloadDisabled = await page.getByRole("button", { name: /FIT original/i }).isDisabled().catch(() => null);
  await page.screenshot({ path: join(artifactDir, "activity-detail-edited.png"), fullPage: false });
} catch (error) {
  results.detailError = String(error);
  await page.screenshot({ path: join(artifactDir, "detail-error.png"), fullPage: false }).catch(() => {});
}

/* ------------------------------- Login ---------------------------------- */
try {
  const status = await goto("/login", "networkidle");
  results.loginStatus = status;
  results.loginBody = (await page.locator("body").innerText()).slice(0, 400);
  await page.screenshot({ path: join(artifactDir, "login.png"), fullPage: false });
} catch (error) {
  results.loginError = String(error);
}

results.consoleErrors = consoleErrors.slice(0, 20);
results.pageErrors = pageErrors.slice(0, 20);
results.artifactDir = artifactDir;

await browser.close();
console.log(JSON.stringify(results, null, 2));
