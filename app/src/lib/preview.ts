// PREVIEW MODE: sample data so the dashboard can be screenshotted without Phantom.
// It works ONLY in local development (`npm run dev`), opened with /app?preview=1 or ?preview=empty.
//
// Why it can never turn on in production: Next.js replaces process.env.NODE_ENV with the
// fixed text "production" when it builds the app. The check below then becomes
// `"production" === "development"`, which is always false, so the build drops the
// sample-data file completely. There is no URL, setting or env var that can switch it on.
import type { PreviewData } from "./previewData";

export async function loadPreview(): Promise<PreviewData | null> {
  if (process.env.NODE_ENV !== "development") return null;
  const kind = new URLSearchParams(window.location.search).get("preview");
  if (kind !== "1" && kind !== "empty") return null;
  const { makePreview } = await import("./previewData");
  return makePreview(kind);
}

export type { PreviewData };
