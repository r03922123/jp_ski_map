// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, expect, it } from "vitest";

// public/sw.js itself over an in-memory CacheStorage, one worker a build
const path = (r: string | Request) => {
  const u = new URL(typeof r === "string" ? r : r.url, "http://h");
  return u.href;
};
class MemoryCache {
  files = new Map<string, Response>();
  match = async (r: string | Request) => this.files.get(path(r))?.clone();
  put = async (r: string | Request, res: Response) => {
    this.files.delete(path(r));
    this.files.set(path(r), res);
  };
  delete = async (r: string | Request) => this.files.delete(path(r));
  keys = async () => [...this.files.keys()].map((url) => ({ url }) as Request);
  add = async (r: string) => this.put(r, await net(path(r)));
}
let stores: Map<string, MemoryCache>;
let net: (url: string) => Promise<Response>;
const caches = {
  open: async (name: string) => {
    if (!stores.has(name)) stores.set(name, new MemoryCache());
    return stores.get(name) as MemoryCache;
  },
  keys: async () => [...stores.keys()],
  delete: async (name: string) => stores.delete(name),
  match: async (r: string | Request) => {
    for (const c of stores.values()) {
      const hit = await c.match(r);
      if (hit) return hit;
    }
  },
};
type Hears = Record<string, (e: object) => void>;

async function worker(build: string) {
  const hears: Hears = {};
  const self = {
    location: { origin: "http://h", href: `http://h/sw.js?build=${build}` },
    addEventListener: (type: string, f: (e: object) => void) => {
      hears[type] = f;
    },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  new Function("self", "caches", "fetch", readFileSync("public/sw.js", "utf8"))(
    self,
    caches,
    (r: string | Request) => net(path(r)),
  );
  const run = async (type: string, event: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    hears[type]({
      ...event,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => {
        answer = p;
      },
    });
    const res = await answer;
    await Promise.all(waits);
    await new Promise((r) => setTimeout(r)); // puts nobody waits for
    return res as Response;
  };
  await run("install");
  await run("activate");
  return (url: string, mode = "cors") =>
    run("fetch", {
      request: {
        url: `http://h${url}`,
        method: "GET",
        mode,
        headers: new Headers(),
      },
    });
}
const online = async (url: string) => new Response(`net ${url}`);
const offline = async () => {
  throw new TypeError("Failed to fetch");
};
const inStore = (name: string) => [...(stores.get(name)?.files.keys() ?? [])];

beforeEach(() => {
  stores = new Map();
  net = online;
});

it("keeps at most 60 bus and ranking answers, the newest, and always the base data", async () => {
  const ask = await worker("a");
  await ask("/api/ski-lines");
  for (let i = 0; i < 100; i++) await ask(`/api/bus/options?at=${i}`);
  await ask("/api/bus/options?at=45"); // asked again: new once more
  for (let i = 100; i < 106; i++) await ask(`/api/bus/options?at=${i}`);
  const kept = inStore("hakuba-data-v2");
  const buses = kept.filter((u) => u.includes("options"));
  expect(buses).toHaveLength(60);
  expect(buses).toContain("http://h/api/bus/options?at=45");
  expect(buses).not.toContain("http://h/api/bus/options?at=46");
  expect(kept).toContain("http://h/api/snow/resorts");
  expect(kept).toContain("http://h/api/ski-lines");
});

it("keeps the app shell of two builds, no more, and carries over what is still used", async () => {
  await caches.open("hakuba-shell-v3"); // the name before builds had one each
  const shells = () => [...stores.keys()].filter((k) => k.includes("shell"));
  const same = "/_next/static/same.js";
  for (const build of ["a", "b", "c"]) await (await worker(build))(same);
  expect(shells()).toEqual(["hakuba-shell-b", "hakuba-shell-c"]);
  net = offline;
  const ask = await worker("c");
  expect(await (await ask(same)).text()).toBe(`net http://h${same}`);
});

it("offline, says a page was not saved, and never shows the map at its address", async () => {
  const ask = await worker("a");
  await ask("/today", "navigate");
  net = offline;
  expect(await (await ask("/today", "navigate")).text()).toBe(
    "net http://h/today",
  );
  expect(await (await ask("/?to=happo-one", "navigate")).text()).toBe(
    "net http://h/",
  );
  const missing = await ask("/parchment", "navigate");
  expect(missing.status).toBe(503);
  expect(missing.headers.get("Content-Type")).toContain("text/html");
  expect(await missing.text()).toContain("This page isn't saved for offline");
});

it("keeps one copy of the map page, whatever trip its address holds", async () => {
  const ask = await worker("a");
  for (const id of ["goryu", "cortina"]) await ask(`/?to=${id}`, "navigate");
  expect(inStore("hakuba-shell-a").filter((u) => u.includes("?"))).toEqual([]);
});
