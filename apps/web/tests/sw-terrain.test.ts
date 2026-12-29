// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const SHADE = "/map/hakuba-shade-v1.pmtiles";
const SIZE = 1000;

/** A file whose PMTiles header says where its tiles end. */
function file(size = SIZE) {
  const bytes = new Uint8Array(size).fill(7);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(56, BigInt(200), true);
  view.setBigUint64(64, BigInt(SIZE - 200), true);
  return bytes;
}

// public/sw.js itself, with the few worker globals it touches
let saved: Map<string, Response>;
let answers: (init?: RequestInit) => Response;
let hears: Record<string, (e: object) => void>;
beforeEach(() => {
  saved = new Map();
  hears = {};
  const cache = {
    match: async (url: string) =>
      saved.get(new URL(url, "http://h").pathname)?.clone(),
    put: async (url: string, r: Response) => void saved.set(url, r),
    delete: async (url: string) =>
      saved.delete(new URL(url, "http://h").pathname),
    add: async (url: string) => void saved.set(url, answers()),
  };
  const self = {
    location: { origin: "http://h", href: "http://h/sw.js" },
    addEventListener: (type: string, f: (e: object) => void) => {
      hears[type] = f;
    },
  };
  const net = vi.fn(async (_: unknown, init?: RequestInit) => answers(init));
  new Function("self", "caches", "fetch", readFileSync("public/sw.js", "utf8"))(
    self,
    { open: async () => cache },
    net,
  );
});

const save = async () => {
  let done: Promise<unknown> = Promise.resolve();
  hears.message({
    data: { type: "HAKUBA_SAVE_TERRAIN" },
    waitUntil: (p: Promise<unknown>) => {
      done = p;
    },
  });
  await done;
};
const ask = async (range: string) => {
  let answer: Promise<Response> | undefined;
  hears.fetch({
    request: new Request(`http://h${SHADE}`, { headers: { range } }),
    respondWith: (r: Promise<Response>) => {
      answer = r;
    },
  });
  return (await answer) as Response;
};

it("saves a whole file and answers parts of it", async () => {
  answers = () => new Response(file());
  await save();
  answers = () => new Response("network");
  const part = await ask("bytes=900-999");
  expect([part.status, (await part.arrayBuffer()).byteLength]).toEqual([
    206, 100,
  ]);
});

it("does not save a file that came cut off with a 200", async () => {
  answers = () => new Response(file(300));
  await save();
  expect(saved.size).toBe(0);
});

it("asks the network past the browser's own cache, where the parts are", async () => {
  const seen: unknown[] = [];
  answers = (init) => {
    seen.push(init?.cache);
    return new Response(file());
  };
  await save();
  expect(seen).toEqual(["reload", "reload"]);
});

it("drops a cut-off file saved earlier and goes to the network", async () => {
  saved.set(SHADE, new Response(file(300)));
  answers = () => new Response("network", { status: 206 });
  expect(await (await ask("bytes=900-999")).text()).toBe("network");
  expect(saved.size).toBe(0);
});

async function pack(retry: boolean) {
  let done: Promise<unknown> = Promise.resolve();
  let report!: {
    failed: boolean;
    files: { url: string; bytes: number; savedAt: string | null }[];
  };
  hears.message({
    data: { type: "HAKUBA_PACK", retry },
    ports: [
      {
        postMessage: (result: typeof report) => {
          report = result;
        },
      },
    ],
    waitUntil: (p: Promise<unknown>) => {
      done = p;
    },
  });
  await done;
  return report;
}

it("measures the saved bytes, repairs a truncated file and keeps the date on failed refresh", async () => {
  saved.set(SHADE, new Response(file(300)));
  const before = await pack(false);
  expect(before.files.every((f) => f.bytes === 0)).toBe(true);
  answers = () => new Response(file());
  const after = await pack(true);
  expect(after.failed).toBe(false);
  expect(after.files).toHaveLength(9);
  expect(after.files.every((f) => f.bytes === SIZE && f.savedAt)).toBe(true);
  answers = () => new Response("down", { status: 502 });
  const failed = await pack(true);
  expect(failed.failed).toBe(true);
  expect(failed.files).toEqual(after.files);
});
