import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:8010";

// `pnpm dev:https` serves a phone on the LAN. Next's dev server blocks its own dev
// resources (HMR and the app's dev chunks) for any other host, which left the phone
// with a page that never started. Dev-only: this Mac's own addresses.
const lanHosts = Object.values(networkInterfaces())
  .flat()
  .flatMap((i) => (i && i.family === "IPv4" && !i.internal ? [i.address] : []));

// Names the service worker's app shell (public/sw.js). Kept in the environment, so the build's own
// processes agree on it.
process.env.HAKUBA_WEB_BUILD ??=
  process.env.NODE_ENV === "production" ? Date.now().toString(36) : "dev";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: process.env.HAKUBA_WEB_BUILD },
  /* config options here */
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1", ...lanHosts],
  cacheComponents: true,
  partialPrefetching: true,
  // Vercel hands a build the cache of another deployment, and Turbopack took an old globals.css
  // from it (2026-12-29, a preview of PR 336): white words on white, with every check green
  experimental: {
    turbopackFileSystemCacheForBuild: false,
    optimizePackageImports: ["lucide-react", "@base-ui/react"],
  },
  // the share cards' terrain and fonts, read by name at run time (src/lib/share/render.ts)
  outputFileTracingIncludes: { "/card/*": ["./src/assets/card/*"] },
  // that page reads one text file, and took the whole folder of maps into its function
  outputFileTracingExcludes: { "/connect/tools": ["./public/map/**/*"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // SPEC-deploy: basic hardening for the public site. A full CSP is out of scope for now
  // (MapLibre's workers and OpenFreeMap tiles need careful tuning).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=()",
          },
        ],
      },
      {
        // the terrain files carry a version in their name
        source: "/map/:file(.+\\.pmtiles|resorts/v\\d+/.+\\.(?:webp|bin))",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/map/style.json",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=3600, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/maplibre/maplibre-gl-worker.mjs",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
  // The browser only ever talks to /api; upstream services stay behind the FastAPI service.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
