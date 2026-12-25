import { chromium } from "playwright-core";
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
  viewport: { width: 1440, height: 1100 },
  colorScheme: "dark",
  locale: "es-ES",
});
const page = await context.newPage();
const errors = [];
const pageErrors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
const results = {};

try {
  const response = await page.goto("http://localhost:3000/", {
    waitUntil: "domcontentloaded",
    timeout: 120000,
  });
  results.status = response?.status();
  await page.getByText("Panel de rendimiento", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByText("Volumen de entrenamiento", { exact: true }).waitFor({ timeout: 20000 });
  await page.locator("canvas").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  results.canvases = await page.locator("canvas").count();
  results.kpiCards = await page.locator("main .grid.grid-cols-2 > div").count().catch(() => 0);
  results.hasForma = await page.getByText("Forma actual", { exact: true }).isVisible();
  results.hasCalendar = await page.locator('[aria-label^="Calendario de constancia"]').isVisible();
  results.rows = await page.locator("table tbody tr").count();
  await page.screenshot({ path: join(artifactDir, "dashboard-full.png"), fullPage: true });
  await page.screenshot({ path: join(artifactDir, "dashboard-viewport.png"), fullPage: false });

  // Cambiar a 7d
  await page.getByRole("button", { name: "7d", exact: true }).click();
  await page.waitForTimeout(900);
  results.period7dActive = await page
    .getByRole("button", { name: "7d", exact: true })
    .getAttribute("aria-pressed");
  results.periodLabel7d = await page.getByText(/Últimos 7 días/).first().isVisible();
  results.rows7d = await page.locator("table tbody tr").count();

  // Todo + mensual
  await page.getByRole("button", { name: "Todo", exact: true }).click();
  await page.getByRole("button", { name: "Mensual", exact: true }).click();
  await page.waitForTimeout(900);
  results.volumeMonthlyPressed = await page
    .getByRole("button", { name: "Mensual", exact: true })
    .getAttribute("aria-pressed");
  results.rowsAll = await page.locator("table tbody tr").count();
  await page.screenshot({ path: join(artifactDir, "dashboard-all-monthly.png"), fullPage: false });

  // Filtro de texto
  await page.getByLabel("Buscar actividades").fill("Valdebebas");
  await page.waitForTimeout(500);
  results.filteredRows = await page.locator("table tbody tr").count();
  const firstRow = await page.locator("table tbody tr").first().innerText().catch(() => "");
  results.firstFilteredRow = firstRow.slice(0, 140);

  // Rango personalizado
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  await page.waitForTimeout(600);
  results.customInputs = await page.locator('input[type="date"]').count();

  // Abrir actividad
  await page.getByLabel("Buscar actividades").fill("");
  await page.waitForTimeout(400);
  const link = page.locator("table tbody tr a").first();
  const href = await link.getAttribute("href");
  results.firstActivityHref = href;
} catch (error) {
  results.error = String(error);
  await page.screenshot({ path: join(artifactDir, "dashboard-error.png"), fullPage: false }).catch(() => {});
}
results.consoleErrors = errors.slice(0, 10);
results.pageErrors = pageErrors.slice(0, 10);
await browser.close();
console.log(JSON.stringify(results, null, 2));
