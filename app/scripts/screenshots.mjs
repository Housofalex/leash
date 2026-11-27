// Takes screenshots of the running app at desktop and phone size, for design checks.
// Usage (app must be running):  node scripts/screenshots.mjs [outDir] [baseUrl]
// The dashboard "preview" shots only work with `npm run dev` (preview mode is dev-only).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const out = process.argv[2] ?? "screenshots";
const base = process.argv[3] ?? "http://localhost:3000";
mkdirSync(out, { recursive: true });

const sizes = {
  desktop: { width: 1440, height: 900, isMobile: false },
  phone: { width: 390, height: 844, isMobile: true },
};

// [file name, path, wait ms before shot, optional action]
const only = process.argv[4] ? new RegExp(process.argv[4]) : null;
const shots = [
  ["product", "/product", 1500],
  ["how-to-use", "/how-to-use", 3000],
  ["how-to-use-apart", "/how-to-use", 2500, async (page) => {
    await page.getByRole("button", { name: "Take it apart" }).click();
    await page.getByRole("button", { name: /^The agent/ }).last().click();
    await page.waitForTimeout(2000);
  }],
  ["roadmap", "/roadmap", 1500],
  ["legal", "/legal", 1500],
  ["app-no-wallet", "/app", 3000],
  ["app-preview", "/app?preview=1", 3500],
  ["app-preview-blocked", "/app?preview=1", 3000, async (page) => {
    const tour = page.getByRole("button", { name: "Skip tour" });
    if (await tour.count()) await tour.click();
    await page.getByRole("button", { name: "Try to overspend" }).click();
    await page.waitForTimeout(2200);
  }],
];

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
for (const [sizeName, size] of Object.entries(sizes)) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.isMobile ? 2 : 1,
    isMobile: size.isMobile,
    hasTouch: size.isMobile,
  });
  const page = await context.newPage();
  page.on("pageerror", (err) => console.log(`  page error on ${sizeName}: ${err.message}`));
  for (const [name, path, wait, action] of shots) {
    if (only && !only.test(name)) continue;
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(wait);
    if (action) await action(page);
    const file = `${out}/${name}-${sizeName}.png`;
    await page.screenshot({ path: file, fullPage: true });
    console.log("saved", file);
  }
  await context.close();
}
await browser.close();
