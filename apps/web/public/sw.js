/* Hakuba Ski Map Service Worker — caches app shell, Hakuba tile pack, and GTFS/shuttle data */

// One app shell per build: the page registers this file as /sw.js?build=<id> (lib/offline.ts)
const SHELL_PREFIX = "hakuba-shell-";
const SHELL_CACHE =
  SHELL_PREFIX +
  (new URL(self.location.href).searchParams.get("build") ?? "dev");
const DATA_CACHE = "hakuba-data-v2";
const TILE_CACHE = "hakuba-tiles-v3";

const SHELL_PRECACHE = [
  "/",
  "/connect",
  "/offline",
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

// Bus times and rankings are kept per address, start and minute included: the newest of them stay
const DATA_MAX = 60;
const DATA_ALWAYS = new Set([...DATA_PRECACHE, "/api/ski-lines"]);

async function saveData(request, response) {
  const cache = await caches.open(DATA_CACHE);
  await cache.put(request, dated(response)); // a new copy moves its key to the end
  const others = (await cache.keys()).filter((r) => {
    const { pathname, search } = new URL(r.url);
    return search !== "" || !DATA_ALWAYS.has(pathname);
  });
  const extra = others.slice(0, Math.max(0, others.length - DATA_MAX));
  await Promise.all(extra.map((r) => cache.delete(r)));
}

/** This build's copy, else the one from the build before (or the tiles). */
async function saved(request) {
  const shell = await caches.open(SHELL_CACHE);
  return (await shell.match(request)) ?? caches.match(request);
}

const NOT_SAVED = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not saved for offline</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;
font:16px/1.5 system-ui,sans-serif;color:#14181f;background:#fff;text-align:center;text-wrap:balance}
main{display:grid;gap:16px;justify-items:center}
h1{margin:0;font-size:20px}p{margin:0}
a{display:inline-block;padding:12px 20px;border-radius:12px;background:#0b57d0;color:#fff;font-weight:600;text-decoration:none}
</style>
<main data-not-saved>
<h1>This page isn't saved for offline</h1>
<p>Open it once with a connection to keep it.</p>
<p lang="ja"><strong>このページはオフライン用に保存されていません</strong><br>一度オンラインで開くと保存されます。</p>
<p><a href="/">Open the map · <span lang="ja">地図を開く</span></a></p>
</main>
</html>`;

/** A page with no network: itself, the map for any address of the map, else a page that says so. */
async function savedPage(request) {
  const { pathname } = new URL(request.url);
  const page =
    (await saved(request)) ?? (pathname === "/" ? await saved("/") : undefined);
  return (
    page ??
    new Response(NOT_SAVED, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    })
  );
}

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
        await cache.put(url, dated(res));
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

// The device save time is separate from the provider's observation time.
const SAVED_AT = "X-Hakuba-Saved-At";
function dated(response) {
  const headers = new Headers(response.headers);
  headers.set(SAVED_AT, new Date().toISOString());
  return new Response(response.body, { status: response.status, headers });
}

async function refresh(cacheName, url) {
  const cache = await caches.open(cacheName);
  const response = await fetch(url, {
    cache: "reload",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    // Release the install worker's limited fetch slots even for failed feeds.
    await response.body?.cancel();
    throw new Error("Download failed");
  }
  await cache.put(url, cacheName === DATA_CACHE ? dated(response) : response);
}

function precache() {
  return Promise.allSettled([
    ...SHELL_PRECACHE.map((url) => refresh(SHELL_CACHE, url)),
    ...DATA_PRECACHE.map((url) => refresh(DATA_CACHE, url)),
  ]);
}

// A fixed inventory only. Never replay searches or location-specific requests.
// Immutable terrain files are reused after validation, including on a manual retry.
async function pack(retry) {
  const downloads = retry
    ? await Promise.all([precache(), saveTerrain()])
    : null;
  const failed = downloads?.[0].some((r) => r.status === "rejected") ?? false;
  const files = await Promise.all(
    [...TERRAIN, ...DATA_PRECACHE].map(async (url) => {
      const terrain = TERRAIN.includes(url);
      const cache = await caches.open(terrain ? TILE_CACHE : DATA_CACHE);
      const copy = await cache.match(url);
      if (!copy) return { url, bytes: 0, savedAt: null };
      const file = await copy.blob();
      const valid = !terrain || (await isWhole(file));
      return {
        url,
        bytes: valid ? file.size : 0,
        savedAt: valid ? copy.headers.get(SAVED_AT) : null,
      };
    }),
  );
  return { files, failed };
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "HAKUBA_SAVE_TERRAIN")
    event.waitUntil(saveTerrain());
  if (event.data?.type === "HAKUBA_PACK" && event.ports[0]) {
    const port = event.ports[0];
    event.waitUntil(
      pack(event.data.retry === true).then(
        (report) => port.postMessage(report),
        () => port.postMessage(null),
      ),
    );
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        // the page that brought this build loaded its files through the worker before it, into
        // that one's shell: the newest other shell stays until the next build
        const before = keys
          .filter((k) => k.startsWith(SHELL_PREFIX) && k !== SHELL_CACHE)
          .at(-1);
        const keep = new Set([SHELL_CACHE, before, DATA_CACHE, TILE_CACHE]);
        return Promise.all(
          keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)),
        );
      })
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
            // the map is one page whatever its address says: one copy, not one a trip
            const page = url.pathname === "/" ? "/" : request;
            caches.open(SHELL_CACHE).then((c) => c.put(page, copy));
          }
          return res;
        })
        .catch(() => savedPage(request)),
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
      caches.open(SHELL_CACHE).then(async (shell) => {
        const mine = await shell.match(request);
        if (mine) return mine;
        // a file that didn't change since the build before moves on to this one's shell
        const res = (await caches.match(request)) ?? (await fetch(request));
        if (res.ok) shell.put(request, res.clone());
        return res;
      }),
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
        .catch(async () => (await saved(request)) ?? Response.error()),
    );
    return;
  }

  // 4. GTFS / shuttle timetable & resort data: network-first, cache fallback
  if (isApiDataRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            event.waitUntil(saveData(request, res.clone()));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) {
            // marked, so the page doesn't take it for a fresh answer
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
