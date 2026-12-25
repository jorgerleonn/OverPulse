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
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
  locale: "es-ES",
});
const page = await context.newPage();
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

const pages = [
  { name: "dashboard", path: "/", wait: "Volumen de entrenamiento", timeout: 30000 },
  { name: "import", path: "/import", wait: "Importar actividades", timeout: 30000 },
  { name: "heatmap", path: "/heatmap", wait: "Mapa de calor", timeout: 60000, canvas: true, heading: true },
  { name: "detail", path: "/activities/demo-0060", wait: "Mapa de ruta", timeout: 60000, canvas: true },
  { name: "analytics", path: "/analytics", wait: "Récords personales", timeout: 30000 },
  { name: "settings", path: "/settings", wait: "Ajustes del motor", timeout: 30000 },
];
const results = {};

for (const item of pages) {
  try {
    const response = await page.goto(`http://localhost:3000${item.path}`, {
      waitUntil: "domcontentloaded",
      timeout: 120000,
    });
    if (item.heading) {
      await page.getByRole("heading", { name: item.wait, exact: true }).waitFor({ timeout: item.timeout });
    } else {
      await page.getByText(item.wait, { exact: true }).first().waitFor({ timeout: item.timeout });
    }
    if (item.canvas) {
      await page.locator(".maplibregl-canvas").waitFor({ timeout: 60000 });
      await page.waitForTimeout(3500);
    } else {
      await page.waitForTimeout(1600);
    }
    const metrics = await page.evaluate(() => {
      const doc = document.documentElement;
      const overflowing = [];
      const vw = window.innerWidth;
      for (const el of document.querySelectorAll("main *")) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.right > vw + 2) {
          const style = getComputedStyle(el);
          // Ignorar elementos dentro de contenedores con scroll horizontal propio
          let parent = el.parentElement;
          let insideScrollable = false;
          while (parent && parent !== document.body) {
            const ps = getComputedStyle(parent);
            if (ps.overflowX === "auto" || ps.overflowX === "scroll" || ps.overflowX === "hidden") {
              insideScrollable = true;
              break;
            }
            parent = parent.parentElement;
          }
          if (!insideScrollable && style.position !== "fixed") {
            overflowing.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)}`);
          }
        }
      }
      return {
        scrollWidth: doc.scrollWidth,
        innerWidth: vw,
        bodyScrollWidth: document.body.scrollWidth,
        overflowing: overflowing.slice(0, 6),
        mainHeight: document.querySelector("main")?.getBoundingClientRect().height,
      };
    });
    results[item.name] = { status: response?.status(), ...metrics };
    await page.screenshot({
      path: join(artifactDir, `mobile-${item.name}.png`),
      fullPage: false,
    });
  } catch (error) {
    results[item.name] = { error: String(error) };
    await page.screenshot({ path: join(artifactDir, `mobile-${item.name}-error.png`) }).catch(() => {});
  }
}
results.consoleErrors = errors.slice(0, 12);
await browser.close();
console.log(JSON.stringify(results, null, 2));
