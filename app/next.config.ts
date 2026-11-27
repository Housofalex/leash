import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Hide the small Next.js badge that dev mode shows in the corner.
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    // Anchor's browser code mentions Node's "fs" module (only used on servers).
    // In the browser we swap it for an empty file so the build works.
    resolveAlias: {
      fs: { browser: "./src/lib/empty.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
