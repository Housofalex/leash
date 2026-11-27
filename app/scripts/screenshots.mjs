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
const shots = [
  ["landing-start", "/", 3500],
  ["landing-blocked", "/", 9800],
  ["app-no-wallet", "/app", 2500],
  ["app-preview", "/app?preview=1", 2500],
  ["app-preview-empty", "/app?preview=empty", 2500],
  ["app-preview-blocked", "/app?preview=1", 1500, async (page) => {
    await page.getByRole("button", { name: "Try to overspend" }).click();
    await page.waitForTimeout(2200);
  }],
];

const browser = await chromium.launch();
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
