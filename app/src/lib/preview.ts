// Preview mode: sample data so the dashboard can be screenshotted without a wallet.
// Development only (`npm run dev`), via /app?preview=1 or ?preview=empty.
// Next.js inlines process.env.NODE_ENV as "production" at build time, so the check
// below is constant-false there and the sample-data module is dropped from the build.
// No URL, setting or env var can enable it in production.
import type { PreviewData } from "./previewData";

export async function loadPreview(): Promise<PreviewData | null> {
  if (process.env.NODE_ENV !== "development") return null;
  const kind = new URLSearchParams(window.location.search).get("preview");
  if (kind !== "1" && kind !== "empty") return null;
  const { makePreview } = await import("./previewData");
  return makePreview(kind);
}

export type { PreviewData };
