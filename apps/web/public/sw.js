/* Hakuba Ski Map Service Worker — caches app shell, Hakuba tile pack, and GTFS/shuttle data */

const SHELL_CACHE = "hakuba-shell-v3";
const DATA_CACHE = "hakuba-data-v2";
const TILE_CACHE = "hakuba-tiles-v3";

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

const TILE_HOSTS = ["tiles.openfreemap.org"];

// The valley's heights and shading (6.8 MB, SPEC-hakuba-table T1), so the mountains still
// show offline. The style's own files: a new version there needs its name here.
const TERRAIN = ["/map/hakuba-dem-v1.pmtiles", "/map/hakuba-shade-v1.pmtiles"];

async function saveTerrain() {
  const cache = await caches.open(TILE_CACHE);
  await Promise.allSettled(
    TERRAIN.map(async (url) => {
      if (await savedWhole(cache, url)) return;
      // past the browser's own cache: it holds parts of this file, and Chrome can hand those
      // back as a 200 that ends early
      const res = await fetch(url, { cache: "reload" });
      if (res.ok && (await isWhole(await res.clone().blob())))
        await cache.put(url, res);
    }),
  );
}

/** Whether a PMTiles file reaches as far as its header says (bytes 56 and 64: tiles at, length). */
async function isWhole(file) {
  if (file.size < 72) return false;
  const head = new DataView(await file.slice(56, 72).arrayBuffer());
  const end = head.getBigUint64(0, true) + head.getBigUint64(8, true);
  return file.size >= Number(end);
}

/** The saved file, unless an earlier version of this worker kept only the start of it. */
async function savedWhole(cache, url) {
  const file = await (await cache.match(url))?.blob();
  if (!file || (await isWhole(file))) return file;
  await cache.delete(url);
}

/** The part of a saved file the map asked for: a cache keeps only whole answers. */
async function savedPart(request) {
  const file = await savedWhole(await caches.open(TILE_CACHE), request.url);
  if (!file) return null;
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("range") ?? "");
  if (!range) return new Response(file);
  const [start, last] = [Number(range[1]), Number(range[2])];
  if (start >= file.size)
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${file.size}` },
    });
  const end = Math.min(last + 1, file.size);
  return new Response(file.slice(start, end), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${end - 1}/${file.size}` },
  });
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

  // the terrain: the saved file once there is one, else its parts from the network
  if (url.origin === self.location.origin && TERRAIN.includes(url.pathname)) {
    event.respondWith(
      savedPart(request).then((part) => part ?? fetch(request)),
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
