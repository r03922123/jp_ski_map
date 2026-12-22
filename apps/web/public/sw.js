/* Hakuba Ski Map Service Worker — caches app shell, Hakuba tile pack, and GTFS/shuttle data */

const SHELL_CACHE = "hakuba-shell-v2";
const DATA_CACHE = "hakuba-data-v2";
const TILE_CACHE = "hakuba-tiles-v2";

const SHELL_PRECACHE = [
  "/",
  "/connect",
  "/manifest.webmanifest",
  "/maplibre/maplibre-gl-worker.mjs",
  "/map/style.json",
];

const DATA_PRECACHE = [
  "/api/resorts",
  "/api/bus/map",
  "/api/bus/season",
  "/api/weather",
  "/api/snow/resorts",
  "/api/snow/ski-days",
  "/api/elevation-profiles",
];

const TILE_HOSTS = ["tiles.openfreemap.org", "s3.amazonaws.com"];

// The valley's terrain, so the mountains still show offline: every tile of the style's
// terrain source over the Hakuba bbox (40 tiles, 2.9 MB; docs/design/phase-2/map).
const TERRAIN_BBOX = { west: 137.75, south: 36.55, east: 137.95, north: 36.9 };
const TERRAIN_ZOOMS = [8, 9, 10, 11, 12];

function terrainUrls() {
  const x = (lng, n) => Math.floor(((lng + 180) / 360) * n);
  const y = (lat, n) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  };
  const { west, south, east, north } = TERRAIN_BBOX;
  return TERRAIN_ZOOMS.flatMap((z) => {
    const n = 2 ** z;
    const urls = [];
    for (let i = x(west, n); i <= x(east, n); i++)
      for (let j = y(north, n); j <= y(south, n); j++)
        urls.push(
          `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${i}/${j}.png`,
        );
    return urls;
  });
}

async function saveTerrain() {
  const cache = await caches.open(TILE_CACHE);
  await Promise.allSettled(
    terrainUrls().map(async (url) => {
      if (!(await cache.match(url))) await cache.add(url);
    }),
  );
}

// the page asks once it is idle, so the first map never waits for this
self.addEventListener("message", (event) => {
  if (event.data?.type === "HAKUBA_SAVE_TERRAIN")
    event.waitUntil(saveTerrain());
});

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
      url.pathname === "/api/elevation-profiles" ||
      url.pathname.startsWith("/api/rank") ||
      // a link's place ids: without the start's name the kept buses don't match offline
      url.pathname === "/api/places/resolve")
  );
}

// Tiles, sprites and glyphs sit at addresses that change with their content. The style and
// tile index don't, so kept forever they would one day point at tiles that are gone.
function isTileRequest(url) {
  return (
    TILE_HOSTS.includes(url.hostname) &&
    /\.(pbf|mvt|png|webp|jpg)$/.test(url.pathname)
  );
}

// Same address, new content after a deploy or an upstream update
function isUnversioned(url) {
  return (
    TILE_HOSTS.includes(url.hostname) ||
    (url.origin === self.location.origin &&
      (url.pathname.startsWith("/maplibre/") ||
        url.pathname.startsWith("/map/")))
  );
}

function isStaticAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") ||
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

  // the map's style, tile index and worker: network-first, the saved copy only offline
  if (isUnversioned(url)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            // the worker and style are precached in the shell: replace that copy, or it answers first
            const name =
              url.origin === self.location.origin ? SHELL_CACHE : TILE_CACHE;
            caches.open(name).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(request)) || Response.error()),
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
            // a place's name isn't data the banner dates
            if (url.pathname !== "/api/places/resolve") notifyCachedTime();
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) {
            // marked, so the page doesn't take it for a fresh answer and move "cached as of"
            const headers = new Headers(cached.headers);
            headers.set("X-Hakuba-Cached", "1");
            return new Response(cached.body, {
              status: cached.status,
              headers,
            });
          }
          return new Response(JSON.stringify({ error: "offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }),
    );
  }
});
