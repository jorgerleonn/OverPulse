import { chromium } from "playwright-core";
import { join } from "node:path";

const executablePath = join(
  process.env.LOCALAPPDATA ?? "",
  "ms-playwright",
  "chromium-1260",
  "chrome-win64",
  "chrome.exe",
);
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ["--no-sandbox", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
const requests = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
page.on("response", (r) => {
  const url = r.url();
  if (url.includes("carto") || url.includes("openfreemap") || url.includes(".pbf") || url.includes("tiles")) {
    requests.push(`${r.status()} ${url.slice(0, 120)}`);
  }
});
page.on("requestfailed", (r) => {
  const url = r.url();
  if (!url.startsWith("http://localhost")) logs.push(`REQFAIL ${url.slice(0, 120)} ${r.failure()?.errorText}`);
});
await page.goto("http://localhost:3000/activities/demo-0060", { waitUntil: "domcontentloaded", timeout: 90000 });
await page.getByText("Mapa de ruta", { exact: true }).waitFor({ timeout: 30000 });
await page.locator(".maplibregl-canvas").waitFor({ timeout: 60000 });
await page.waitForTimeout(6000);

const info = await page.evaluate(() => {
  const canvas = document.querySelector(".maplibregl-canvas");
  const mapEl = document.querySelector(".maplibregl-map");
  const ctrl = document.querySelector(".maplibregl-control-container");
  const gl = canvas ? (canvas.getContext("webgl2") || canvas.getContext("webgl")) : null;
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.x, y: r.y, w: r.width, h: r.height, display: cs.display, visibility: cs.visibility, opacity: cs.opacity };
  };
  return {
    canvas: rect(canvas),
    mapEl: rect(mapEl),
    ctrl: rect(ctrl),
    ctrlHtml: ctrl ? ctrl.innerHTML.slice(0, 400) : null,
    hasWebGL: Boolean(gl),
    glVendor: gl ? gl.getParameter(gl.VENDOR) : null,
    glRenderer: gl ? gl.getParameter(gl.RENDERER) : null,
    canvasWidth: canvas?.width,
    canvasHeight: canvas?.height,
    layers: Array.from(document.querySelectorAll(".maplibregl-canvas")).length,
    bodyText: document.body.innerText.includes("No se pudo cargar el mapa base"),
  };
});
console.log("INFO", JSON.stringify(info, null, 2));
console.log("REQUESTS", JSON.stringify(requests.slice(0, 25), null, 2));
console.log("LOGS", JSON.stringify(logs.slice(0, 30), null, 2));
await page.screenshot({ path: join(process.env.LOCALAPPDATA, "Temp", "opencode", "overpulse-qa", "map-debug.png") });
await browser.close();
