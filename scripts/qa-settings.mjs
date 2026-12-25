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
  const response = await page.goto("http://localhost:3000/settings", {
    waitUntil: "domcontentloaded",
    timeout: 120000,
  });
  results.status = response?.status();
  await page.getByText("Ajustes del motor", { exact: true }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(700);
  results.maxHr = await page.locator("#maxHr").inputValue();
  results.restHr = await page.locator("#restHr").inputValue();
  results.threshold = await page.locator("#thresholdPace").inputValue();
  results.zoneInputs = await page.locator('input[aria-label^="Inicio de la zona"]').count();
  results.zonesPreviewRows = await page.locator("aside ul li").count();
  results.saveDisabledInitially = await page.getByRole("button", { name: /Guardar ajustes/i }).isDisabled();
  await page.screenshot({ path: join(artifactDir, "settings-full.png"), fullPage: true });
  await page.screenshot({ path: join(artifactDir, "settings-viewport.png"), fullPage: false });

  // Errores de validación: umbral inválido y FC reposo demasiado alta
  await page.locator("#thresholdPace").fill("abc");
  await page.waitForTimeout(400);
  results.invalidThresholdMessage = await page.getByText(/Usa formato m:ss/i).isVisible();
  results.saveDisabledInvalid = await page.getByRole("button", { name: /Guardar ajustes/i }).isDisabled();
  await page.locator("#thresholdPace").fill("4:30");
  await page.locator("#restHr").fill("180");
  await page.waitForTimeout(400);
  results.restHrErrorMessage = await page.getByText(/al menos 20 ppm menor/i).isVisible();
  await page.locator("#restHr").fill("55");
  await page.waitForTimeout(300);

  // Zonas: romper orden y restaurar con Karvonen
  const zone2 = page.locator('input[aria-label^="Inicio de la zona 3"]');
  await zone2.fill("130");
  await page.waitForTimeout(400);
  results.zoneErrorMessage = await page.getByText(/estrictamente crecientes/i).isVisible();
  await page.getByRole("button", { name: /Karvonen/i }).click();
  await page.waitForTimeout(400);
  results.zoneErrorCleared = !(await page.getByText(/estrictamente crecientes/i).isVisible().catch(() => false));
  results.saveEnabledAfterFix = !(await page.getByRole("button", { name: /Guardar ajustes/i }).isDisabled());

  // Guardar en modo demo
  await page.locator("#maxHr").fill("188");
  await page.getByRole("button", { name: /Guardar ajustes/i }).click();
  await page.waitForTimeout(900);
  results.demoSavedLabel = await page.getByText(/Ajustes aplicados en esta sesión demo/i).isVisible();
  results.recalcDisabledInDemo = await page.getByRole("button", { name: /Recalcular todas las métricas/i }).isDisabled();
  results.maxHrAfterSave = await page.locator("#maxHr").inputValue();
  await page.screenshot({ path: join(artifactDir, "settings-saved.png"), fullPage: true });
} catch (error) {
  results.error = String(error);
  await page.screenshot({ path: join(artifactDir, "settings-error.png"), fullPage: false }).catch(() => {});
}
results.consoleErrors = errors.slice(0, 10);
results.pageErrors = pageErrors.slice(0, 10);
await browser.close();
console.log(JSON.stringify(results, null, 2));
