import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

// RPC endpoints the browser may talk to (HTTP + websocket).
const rpcOrigins = (() => {
  const urls = ["https://api.devnet.solana.com"];
  const custom = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (custom) {
    try { urls.push(new URL(custom).origin); } catch { /* ignore malformed URL */ }
  }
  return urls.flatMap((u) => [u, u.replace(/^http/, "ws")]).join(" ");
})();

// Next.js inlines bootstrap scripts, so 'unsafe-inline' is needed for scripts without nonces.
// 'unsafe-eval' and websocket HMR are only allowed in development.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self' ${rpcOrigins}${dev ? " ws: http://localhost:*" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
  turbopack: {
    // Anchor references Node's "fs" in server-only paths; stub it in browser bundles.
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
