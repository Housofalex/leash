// Records the home intro (video + timed screenshots) for design review.
// Usage: node scripts/intro-capture.mjs <outDir> [baseUrl] [desktop|phone]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const out = process.argv[2] ?? "intro-capture";
const base = process.argv[3] ?? "http://localhost:3000";
const device = process.argv[4] ?? "desktop";
mkdirSync(out, { recursive: true });

const size = device === "phone" ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const context = await browser.newContext({
  viewport: size,
  deviceScaleFactor: 1,
  isMobile: device === "phone",
  hasTouch: device === "phone",
  recordVideo: { dir: out, size },
});
const page = await context.newPage();
const external = [];
page.on("request", (r) => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) external.push(r.url()); });
page.on("pageerror", (e) => console.log("page error:", e.message));
page.on("console", (m) => { if (m.type() === "error") console.log("console error:", m.text().slice(0, 200)); });

await page.goto(base + "/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/${device}-00-loader.png` });
await page.getByRole("button", { name: "Start" }).waitFor({ timeout: 30000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/${device}-01-hero.png` });
await page.getByRole("button", { name: "Start" }).click();

// Snapshot while the film plays on its own.
const t0 = Date.now();
let n = 2;
while (Date.now() - t0 < 58000) {
  await page.waitForTimeout(2600);
  const label = await page.locator("h1").first().innerText().catch(() => "");
  const file = `${out}/${device}-${String(n).padStart(2, "0")}.png`;
  await page.screenshot({ path: file });
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${file.split("/").pop()} | ${label.replace(/\s+/g, " ").slice(0, 60)}`);
  n++;
  if (/No code can override/.test(label)) break;
}
console.log("2D fallback used:", await page.locator("svg[role=img]").count() > 0);
console.log("external requests:", external.length ? external : "none");
await context.close();
await browser.close();
