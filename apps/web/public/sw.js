/* Hakuba Ski Map Service Worker — caches app shell, Hakuba tile pack, and GTFS/shuttle data */

const SHELL_CACHE = "hakuba-shell-v1";
const DATA_CACHE = "hakuba-data-v2";
const TILE_CACHE = "hakuba-tiles-v1";

const SHELL_PRECACHE = [
  "/",
  "/connect",
  "/manifest.webmanifest",
  "/maplibre/maplibre-gl-worker.mjs",
];

const DATA_PRECACHE = [
  "/api/resorts",
  "/api/bus/map",
  "/api/bus/season",
  "/api/weather",
  "/api/snow/resorts",
];

const TILE_HOSTS = ["tiles.openfreemap.org", "tiles.mapterhorn.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .open(SHELL_CACHE)
        .then((cache) =>
          Promise.allSettled(SHELL_PRECACHE.map((url) => cache.add(url))),
        ),
      caches
        .open(DATA_CACHE)
        .then((cache) =>
          Promise.allSettled(DATA_PRECACHE.map((url) => cache.add(url))),
        ),
    ]).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL_CACHE, DATA_CACHE, TILE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isApiDataRequest(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/api/resorts") ||
      url.pathname.startsWith("/api/bus/") ||
      url.pathname.startsWith("/api/ski-lines") ||
      url.pathname.startsWith("/api/weather") ||
      url.pathname.startsWith("/api/snow") ||
      url.pathname.startsWith("/api/rank"))
  );
}

function isTileRequest(url) {
  return TILE_HOSTS.includes(url.hostname);
}

function isStaticAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") ||
      url.pathname.startsWith("/maplibre/") ||
      url.pathname.endsWith(".webp") ||
      url.pathname.endsWith(".png") ||
      url.pathname.endsWith(".ico"))
  );
}

async function notifyCachedTime() {
  const ts = new Date().toISOString();
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "HAKUBA_CACHE_UPDATED", timestamp: ts });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // 1. Navigation (app shell HTML): network-first, fallback to cached shell
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) || (await caches.match("/"));
          return (
            cached ||
            new Response("Offline", { status: 503, statusText: "Offline" })
          );
        }),
    );
    return;
  }

  // 2. Static assets: cache-first with background fill
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // 3. Hakuba map tiles & terrain: cache-first with network fallback
  if (isTileRequest(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((res) => {
              if (res.ok || res.type === "opaque") {
                const copy = res.clone();
                caches.open(TILE_CACHE).then((c) => c.put(request, copy));
              }
              return res;
            })
            .catch(() => new Response("", { status: 504 })),
      ),
    );
    return;
  }

  // 4. GTFS / shuttle timetable & resort data: network-first, cache fallback
  if (isApiDataRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(request, copy));
            notifyCachedTime();
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: "offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }),
    );
  }
});
