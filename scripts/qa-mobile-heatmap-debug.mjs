import { chromium } from "playwright-core";
import { join } from "node:path";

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
});
const page = await context.newPage();
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
page.on("requestfailed", (r) => {
  if (!r.url().startsWith("http://localhost")) logs.push(`REQFAIL ${r.url().slice(0, 100)} ${r.failure()?.errorText}`);
});
await page.goto("http://localhost:3000/heatmap", { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(7000);
const info = await page.evaluate(() => {
  const q = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.x, y: r.y, w: r.width, h: r.height, display: cs.display, visibility: cs.visibility, opacity: cs.opacity, position: cs.position };
  };
  const buttons = Array.from(document.querySelectorAll("button")).map((b) => ({ text: b.innerText.slice(0, 30), rect: (() => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })() }));
  return {
    canvases: document.querySelectorAll("canvas").length,
    maplibreCanvas: q(".maplibregl-canvas"),
    maplibreMap: q(".maplibregl-map"),
    maplibreCtrl: q(".maplibregl-ctrl"),
    main: q("main"),
    rootFirst: q("main > div"),
    aside: q("aside"),
    buttons: buttons.filter((b) => b.text.includes("Exportar") || b.text.includes("Trazados") || b.text.includes("Densidad")),
    bodyTextStart: document.body.innerText.slice(0, 500),
    loadingBase: document.body.innerText.includes("Cargando mapa…"),
    loadingRoutes: document.body.innerText.includes("Cargando rutas"),
    apiCalls: performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/heatmap")).length,
    errorText: document.body.innerText.includes("No se pudo cargar el mapa base") || document.body.innerText.includes("No se pudieron cargar las rutas"),
  };
});
console.log(JSON.stringify(info, null, 2));
console.log("LOGS", JSON.stringify(logs.slice(0, 25), null, 2));
await page.screenshot({ path: join(process.env.LOCALAPPDATA, "Temp", "opencode", "overpulse-qa", "mobile-heatmap-debug.png") });
await browser.close();
