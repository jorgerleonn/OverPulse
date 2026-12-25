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
  const response = await page.goto("http://localhost:3000/analytics", {
    waitUntil: "domcontentloaded",
    timeout: 120000,
  });
  results.status = response?.status();
  await page.getByText("Récords personales", { exact: true }).waitFor({ timeout: 30000 });
  await page.locator("canvas").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(2200);
  results.canvases = await page.locator("canvas").count();
  results.recordRows = await page.locator("table").first().locator("tbody tr").count();
  results.bodyHasEf = await page.getByText("Eficiencia velocidad-FC (EF)", { exact: true }).isVisible();
  results.bodyHasSummary = await page.getByText("Resumen mensual y anual", { exact: true }).isVisible();
  results.calendarCells = await page
    .locator('[aria-label^="Calendario de constancia"] [role="img"]')
    .count();
  results.prSnippets = await page.locator("table").first().locator("tbody tr").evaluateAll((rows) =>
    rows.slice(0, 7).map((row) => row.innerText.replace(/\s+/g, " ").slice(0, 110)),
  );
  await page.screenshot({ path: join(artifactDir, "analytics-full.png"), fullPage: true });
  await page.screenshot({ path: join(artifactDir, "analytics-viewport.png"), fullPage: false });

  // Cambiar distancia de progresión a 10 km
  await page.getByLabel("Distancia para la progresión de best efforts").click();
  await page.getByRole("option", { name: /^10 km/ }).click();
  await page.waitForTimeout(700);
  results.afterDistanceChangeCanvas = await page.locator("canvas").count();

  // Resumen anual
  await page.getByRole("button", { name: "Anual", exact: true }).click();
  await page.waitForTimeout(500);
  const summaryTable = page.locator("table").last();
  results.annualRows = await summaryTable.locator("tbody tr").count().catch(() => -1);
  results.annualFirstRow = await summaryTable
    .locator("tbody tr")
    .first()
    .innerText()
    .catch(() => "");
  await page.screenshot({ path: join(artifactDir, "analytics-annual.png"), fullPage: false });
} catch (error) {
  results.error = String(error);
  await page.screenshot({ path: join(artifactDir, "analytics-error.png"), fullPage: false }).catch(() => {});
}
results.consoleErrors = errors.slice(0, 10);
results.pageErrors = pageErrors.slice(0, 10);
await browser.close();
console.log(JSON.stringify(results, null, 2));
