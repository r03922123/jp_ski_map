import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { distances, stopsAlong, walk } from "@/components/parchment/footsteps";
import { InkDetailCard } from "@/components/parchment/InkDetailCard";
import ground from "@/components/parchment/ink/ground.json";
import inkLines from "@/components/parchment/ink/lines.json";
import inkPlaces from "@/components/parchment/ink/places.json";
import type { InkLines, Place } from "@/components/parchment/ink-data";
import { pointsOf } from "@/components/parchment/ink-data";
import { type Name, placeNames } from "@/components/parchment/labels";
import { ParchmentMap } from "@/components/parchment/ParchmentMap";
import {
  ORIGIN,
  type Point,
  SHEET,
  toSheet,
} from "@/components/parchment/project";
import { inkOf } from "@/components/parchment/snow-ink";
import {
  clampView,
  type Frame,
  fit,
  fitClear,
  levelOf,
  minK,
  toScreen,
  zoomAt,
} from "@/components/parchment/view";
import { ResortCard } from "@/components/ResortCard";
import type { Resort, ResortSnow } from "@/lib/api";
import { modelSnow, reportedSnow } from "./fixtures/snow";

// the font loader is Next's build step
vi.mock("@/components/parchment/fonts", () => ({
  display: { variable: "" },
  text: { variable: "" },
}));

// read, not imported: the deploy builds apps/web without the repo's data/
const RESORTS: Resort[] = JSON.parse(
  readFileSync("../../data/resorts.json", "utf8"),
);
const LIFTS = {
  open: 3,
  total: 8,
  asOf: "2026-01-12T06:05:00+09:00",
  source: "Reported by the resort (hakubavalley.com)",
};
const SNOW = RESORTS.map((r, i) =>
  i % 2
    ? modelSnow({ resortId: r.id })
    : reportedSnow({ resortId: r.id, lifts: LIFTS }),
);
const LINE = {
  routeId: "v2",
  lineId: "line-v",
  directions: [
    {
      id: "south",
      stops: [
        { stopId: "a", name: "A", first: "08:00", last: "16:00" },
        { stopId: "b", name: "B", first: null, last: null },
      ],
    },
  ],
};
const BUSES = {
  features: [
    {
      properties: { shapeId: "line-v-v2-south", routeId: "v2" },
      geometry: {
        type: "LineString",
        coordinates: [
          [137.888, 36.777],
          [137.87, 36.75],
          [137.8367, 36.663],
        ],
      },
    },
    ...[
      ["a", 137.888, 36.777],
      ["b", 137.87, 36.75],
    ].map(([stopId, lng, lat]) => ({
      properties: { stopId, name: stopId, nameJa: "" },
      geometry: { type: "Point", coordinates: [lng, lat] },
    })),
  ],
};

let answers: Record<string, unknown>;
let headers: Record<string, string>;
let reduced: boolean;
const asked = vi.fn();

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/parchment");
  headers = {};
  reduced = false;
  answers = {
    "/api/resorts": RESORTS,
    "/api/snow/resorts": SNOW,
    "/api/weather": { resorts: [] },
    "/api/bus/map": BUSES,
    "/api/bus/lines/v2": LINE,
  };
  asked.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    asked(url, init?.cache);
    const body = answers[url.split("?")[0]];
    return new Response(JSON.stringify(body ?? { error: "down" }), {
      status: body ? 200 : 502,
      headers,
    });
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: reduced,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // a new Chrome returns a promise here: an effect must not hand it to React as its cleanup
  Element.prototype.scrollIntoView = () => Promise.resolve() as never;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(props: Partial<Parameters<typeof ParchmentMap>[0]> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ParchmentMap initialOpen initialResort={null} {...props} />
    </QueryClientProvider>,
  );
}
const labels = () => [
  ...document.querySelectorAll<HTMLElement>("[data-parchment-resort]"),
];

it("draws every resort the API answers with, and no other", async () => {
  const stranger = {
    ...RESORTS[0],
    id: "a-new-resort",
    name: { en: "A New Resort", ja: "新" },
  };
  answers["/api/resorts"] = [...RESORTS.slice(3), stranger];
  open();
  await waitFor(() => expect(labels()).toHaveLength(RESORTS.length - 2));
  expect(labels().map((l) => l.dataset.parchmentResort)).toEqual(
    [...RESORTS.slice(3), stranger].map((r) => r.id),
  );
});

it("puts the resorts north to south as they are", () => {
  const at = RESORTS.map((r) => r.accessPoints[0].coord);
  const byLatitude = [...at].sort((a, b) => b.lat - a.lat);
  const byY = [...at].sort((a, b) => toSheet(a).y - toSheet(b).y);
  expect(byY).toEqual(byLatitude);
});

it("keeps no snow on the device and asks past every cache", async () => {
  open();
  await waitFor(() => expect(labels()).toHaveLength(RESORTS.length));
  await waitFor(() =>
    expect(document.querySelectorAll("[data-parchment-depth]")).toHaveLength(
      RESORTS.length,
    ),
  );
  expect(window.localStorage).toHaveLength(0);
  expect(new Set(asked.mock.calls.map(([, cache]) => cache))).toEqual(
    new Set(["no-store"]),
  );
});

it.each([
  ["the API fails", () => delete answers["/api/snow/resorts"]],
  [
    "the service worker hands out its saved copy",
    () => {
      // the catalogue has to arrive for the labels to be drawn
      const live = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        headers = url.startsWith("/api/snow") ? { "X-Hakuba-Cached": "1" } : {};
        return live(url, init);
      });
    },
  ],
])("says so and shows no number when %s", async (_, breakIt) => {
  breakIt();
  open({ initialResort: "goryu" });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The snow reports can't be read right now.",
  );
  expect(labels()).toHaveLength(RESORTS.length);
  expect(document.querySelector("[data-parchment-depth]")).toBeNull();
  expect(document.querySelector("[data-snow-depth]")).toHaveTextContent("—");
  expect(document.querySelector("[data-lift-status='unknown']")).toBeVisible();
});

const RESORT = RESORTS.find((r) => r.id === "happo-one") as Resort;
const NUMBERS = [
  "[data-snow-depth]",
  "[data-snow-new]",
  "[data-snow-temp]",
  "[data-lift-status]",
  "[data-resort-status]",
];
it.each<[string, ResortSnow | null, boolean | null]>([
  ["a report", reportedSnow({ lifts: LIFTS }), true],
  ["a model's estimate", modelSnow(), true],
  ["no report", modelSnow({ summitDepthCm: null, newSnowCm: null }), false],
  ["no answer", null, null],
])("says what the home page's card says: %s", (_, snow, isOpen) => {
  const weather = { resortId: RESORT.id, isOpen } as never;
  const wrap = (card: React.ReactNode) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        {card}
      </QueryClientProvider>,
    ).container;
  const home = wrap(
    <ResortCard
      name={RESORT.name}
      website={RESORT.website}
      summary={null}
      failed={false}
      snow={snow}
      weather={weather}
      full
      onClose={() => {}}
    />,
  );
  const ink = wrap(
    <InkDetailCard
      resort={RESORT}
      snow={snow}
      weather={weather}
      waiting={false}
      onShare={() => {}}
      onClose={() => {}}
    />,
  );
  const said = (card: HTMLElement) =>
    NUMBERS.map((n) => {
      const el = card.querySelector(n);
      return [
        n,
        el?.textContent,
        [...(el?.querySelectorAll("time") ?? [])].map((x) => x.dateTime),
        el?.querySelector("[data-stale]") != null,
      ];
    });
  expect(said(ink)).toEqual(said(home));
});

it("walks the chosen line, and starts again on a fresh drawing", async () => {
  open();
  const chip = await screen.findByRole("button", { name: "V2" });
  fireEvent.click(chip);
  await waitFor(() =>
    expect(document.querySelector("[data-footprints='v2']")).not.toBeNull(),
  );
  const first = document.querySelector("[data-footprints]");
  expect(first?.querySelectorAll("animateMotion")).toHaveLength(6);
  expect(document.querySelectorAll("[data-line-stops] li")).toHaveLength(2);
  expect(screen.getByText(/Footprints are illustrative/)).toBeVisible();
  fireEvent.click(chip);
  expect(document.querySelector("[data-footprints]")).toBeNull();
  fireEvent.click(chip);
  await waitFor(() =>
    expect(document.querySelector("[data-footprints]")).not.toBeNull(),
  );
  expect(document.querySelector("[data-footprints]")).not.toBe(first);
});

it("draws the line but no footprints with reduced motion, and unfolds at once", async () => {
  reduced = true;
  open({ initialOpen: false });
  fireEvent.click(screen.getByRole("button", { name: "Unfold the map" }));
  expect(document.querySelector("[data-parchment='open']")).not.toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "V2" }));
  await screen.findByText("Stops, in order");
  expect(document.querySelector("[data-chosen-line='v2']")).not.toBeNull();
  expect(document.querySelector("[data-footprints]")).toBeNull();
});

it("unfolds, can be skipped, and folds back to the blank parchment", async () => {
  vi.useFakeTimers();
  open({ initialOpen: false });
  const state = () =>
    document.querySelector<HTMLElement>("[data-parchment]")?.dataset.parchment;
  expect(state()).toBe("blank");
  expect(labels()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Unfold the map" }));
  expect(state()).toBe("inking");
  act(() => vi.advanceTimersByTime(2000));
  expect(state()).toBe("open");
  fireEvent.click(screen.getByRole("button", { name: "Fold the map" }));
  expect(state()).toBe("blank");
  expect(screen.getByRole("button", { name: "Unfold the map" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Skip reveal" }));
  expect(state()).toBe("open");
});

it("puts the chosen resort in the address, and Escape gives the focus back", async () => {
  open();
  await waitFor(() => expect(labels()).toHaveLength(RESORTS.length));
  const goryu = () =>
    document.querySelector("[data-parchment-resort='goryu']") as HTMLElement;
  fireEvent.click(goryu());
  expect(window.location.search).toBe("?resort=goryu");
  const card = document.querySelector("[data-ink-card='goryu']") as HTMLElement;
  fireEvent.keyDown(card, { key: "Escape" });
  expect(document.querySelector("[data-ink-card]")).toBeNull();
  expect(window.location.search).toBe("");
  await waitFor(() => expect(goryu()).toHaveFocus());
});

it("ignores a resort the API doesn't know", async () => {
  open({ initialResort: "niseko" });
  await waitFor(() => expect(labels()).toHaveLength(RESORTS.length));
  expect(document.querySelector("[data-ink-card]")).toBeNull();
});

it("steps forward only, waits at a stop, and leaves each print where it fell", () => {
  const path = [0, 50, 100].map((x) => ({ x, y: 0 }));
  expect(distances(path)).toEqual([0, 50, 100]);
  // there and back: the second visit to a place is further along
  const back = [0, 50, 100, 50, 0].map((x) => ({ x, y: 0 }));
  expect(stopsAlong(back, [back[0], back[2], back[4]])).toEqual([0, 100, 200]);

  const steps = walk(100, [0, 50], 13);
  const times = steps?.keyTimes.split(";").map(Number) ?? [];
  expect(times[0]).toBe(0);
  expect(times).toEqual([...times].sort((a, b) => a - b));
  for (const p of steps?.prints ?? []) {
    expect(p.keyPoints.split(";")).toHaveLength(times.length);
    expect(p.opacity.split(";")).toHaveLength(times.length);
    const at = p.keyPoints.split(";").map(Number);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  }
  const waits = times.slice(1).map((v, i) => v - times[i]);
  expect(Math.max(...waits)).toBeGreaterThan(3 * Math.min(...waits));
  expect(walk(0, [], 13)).toBeNull();
});

// --- v1.2: the sheet, its ink and its zoom ---
const LINES = inkLines as unknown as InkLines;
const frame = { width: 366, height: 574 };

it("draws the page on the sheet the ink was made for", () => {
  expect(inkPlaces.sheet).toEqual(SHEET);
  expect(inkPlaces.origin).toEqual(ORIGIN);
});

it("draws every run and lift of data/ski_lines.json, and no other", () => {
  const { features } = JSON.parse(
    readFileSync("../../data/ski_lines.json", "utf8"),
  ) as {
    features: {
      properties: { id: string; kind: string; resortId: string };
      geometry: { type: string; coordinates: unknown };
    }[];
  };
  const drawn = new Map(LINES.ski.map((s) => [s.id, s]));
  expect(drawn.size).toBe(features.length);
  for (const { properties: p, geometry: g } of features) {
    const own = drawn.get(p.id.slice(0, 7));
    expect([own?.kind, own?.resort]).toEqual([p.kind, p.resortId]);
    // each drawn point is one of the source's, to a metre
    const source = (
      g.type === "LineString" ? g.coordinates : (g.coordinates as unknown[])[0]
    ) as [number, number][];
    const at = source.map(([lng, lat]) => toSheet({ lng, lat }));
    for (const q of pointsOf(own?.d ?? ""))
      expect(
        Math.min(...at.map((a) => Math.hypot(a.x - q.x, a.y - q.y))),
      ).toBeLessThan(0.3);
  }
});

it("holds the ways and landmarks the sources prove", () => {
  expect(new Set(LINES.links.map((k) => k.resorts.join()))).toEqual(
    new Set(["goryu,hakuba47", "cortina,norikura"]),
  );
  const lakes = LINES.lakes.map((k) => k.ja);
  for (const lake of ["青木湖", "中綱湖", "木崎湖"])
    expect(lakes).toContain(lake);
  expect(LINES.rivers.map((r) => r.ja)).toContain("姫川");
  const peaks = (inkPlaces.places as Place[]).filter((p) => p.kind === "peak");
  expect(peaks.map((p) => p.ja)).toEqual(
    expect.arrayContaining(["白馬岳", "五竜岳", "鹿島槍ヶ岳", "唐松岳"]),
  );
  for (const way of [...LINES.trails, ...LINES.walks]) {
    expect(way.from.ja && way.to.ja).toBeTruthy();
    expect(pointsOf(way.d).length).toBeGreaterThan(1);
  }
  expect(ground.away.length + ground.near.length).toBeGreaterThan(100);
});

it("gives ink to reported new snow alone, the most the darkest", () => {
  const ink = inkOf([
    reportedSnow({
      resortId: "most",
      newSnowCm: 30,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
    }),
    reportedSnow({
      resortId: "some",
      newSnowCm: 15,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
    }),
    reportedSnow({
      resortId: "zero",
      newSnowCm: 0,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
    }),
    modelSnow({ resortId: "model", newSnowCm: 80 }),
    modelSnow({ resortId: "nothing", newSnowCm: null }),
  ]);
  expect(Object.fromEntries([...ink].map(([id, i]) => [id, i.tone]))).toEqual({
    most: 1,
    some: 0.5,
    zero: 0,
  });
  // two centimetres are the most of a poor day, not a black map
  const poor = inkOf([
    reportedSnow({
      newSnowCm: 2,
      newSnowSource: "Reported by the resort (hakubavalley.com)",
    }),
  ]);
  expect(poor.get("happo-one")?.tone).toBe(0.2);
});

it("draws a resort without a report as a ghost, and all of them when the snow fails", async () => {
  answers["/api/snow/resorts"] = SNOW.map((s, i) =>
    i === 0
      ? {
          ...s,
          newSnowCm: 12,
          newSnowSource: "Reported by the resort (hakubavalley.com)",
        }
      : modelSnow({ resortId: s.resortId, newSnowCm: 60 }),
  );
  const { unmount } = open();
  const ink = () =>
    Object.fromEntries(
      [...document.querySelectorAll<SVGElement>("[data-ink-resort]")].map(
        (g) => [g.dataset.inkResort, g.dataset.snowInk],
      ),
    );
  await waitFor(() => expect(ink()[SNOW[0].resortId]).toBe("1.00"));
  expect(Object.values(ink()).filter((v) => v === "none")).toHaveLength(9);
  // the key shows the ghost as the map draws it
  expect(
    document.querySelector("[data-key='ghost'] path")?.getAttribute("opacity"),
  ).toBe(
    document
      .querySelector("[data-snow-ink='none'] > g")
      ?.getAttribute("opacity"),
  );
  unmount();
  delete answers["/api/snow/resorts"];
  open();
  await screen.findByRole("alert");
  await waitFor(() => expect(Object.keys(ink())).toHaveLength(10));
  expect(new Set(Object.values(ink()))).toEqual(new Set(["none"]));
});

it("zooms about a point, and never shows past the sheet", () => {
  const view = { x: 1200, y: 1500, k: 0.5 };
  const at = { x: 100, y: 400 };
  const near = zoomAt(view, frame, at, 2);
  expect(near.k).toBe(1);
  const under = (v: typeof view) => ({
    x: v.x + (at.x - frame.width / 2) / v.k,
    y: v.y + (at.y - frame.height / 2) / v.k,
  });
  expect(under(near).x).toBeCloseTo(under(view).x);
  expect(under(near).y).toBeCloseTo(under(view).y);
  const out = clampView({ x: -500, y: 9000, k: 0.01 }, frame);
  expect(out.k).toBe(minK(frame));
  expect(toScreen({ x: 0, y: 0 }, out, frame).x).toBeLessThanOrEqual(0);
  expect(
    toScreen({ x: 0, y: SHEET.height }, out, frame).y,
  ).toBeGreaterThanOrEqual(frame.height - 0.001);
  // a box goes into the part of the frame that a card leaves free
  const box = { left: 700, right: 1000, top: 1000, bottom: 1200 };
  const v = fit(box, frame, { left: 20, right: 20, top: 20, bottom: 300 });
  expect(toScreen({ x: 700, y: 1000 }, v, frame).x).toBeGreaterThanOrEqual(19);
  expect(toScreen({ x: 700, y: 1200 }, v, frame).y).toBeLessThanOrEqual(275);
  expect([0.2, 0.5, 1].map(levelOf)).toEqual(["valley", "area", "resort"]);
});

it("keeps a resort's pin out of the zoom buttons' corner, on a frame of any size", () => {
  const room = { left: 26, right: 26, top: 40, bottom: 40 };
  const corner = { width: 90, height: 200 };
  const under = (p: Point, f: Frame) =>
    p.x > f.width - corner.width && p.y > f.height - corner.height;
  const covered: string[] = [];
  let moved = 0;
  for (const box of [
    { left: 700, right: 1000, top: 700, bottom: 1300 },
    { left: 711.3, right: 1108.7, top: 903.1, bottom: 1207.9 },
  ])
    for (let width = 296; width <= 406; width += 5)
      for (let height = 420; height <= 720; height += 1) {
        const f = { width, height };
        const foot = { x: box.right, y: box.bottom }; // the lowest lift's, at a corner of the runs
        const plain = fit(box, f, room);
        const v = fitClear(box, foot, f, room, corner);
        if (under(toScreen(foot, v, f), f)) covered.push(`${width}x${height}`);
        if (!under(toScreen(foot, plain, f), f)) expect(v).toEqual(plain);
        else {
          moved += 1;
          // the closer of the two ways out
          const ways = [
            { ...room, right: corner.width + 10 },
            { ...room, bottom: corner.height + 10 },
          ].map((r) => fit(box, f, r).k);
          expect(v.k).toBe(Math.max(...ways));
        }
      }
  expect(moved).toBeGreaterThan(1000);
  expect(covered).toEqual([]);
});

it("lays no name on another, and drops the one there is no room for", () => {
  const name = (key: string, x: number, over: Partial<Name> = {}): Name => ({
    key,
    text: "A mountain",
    at: { x, y: 200 },
    size: 13,
    gap: 8,
    sides: ["right"],
    ...over,
  });
  const placed = placeNames(
    [
      name("a", 100),
      name("b", 110),
      name("c", 110, { gap: 12, sides: ["right", "below"] }),
    ],
    frame,
  );
  expect([...placed.keys()]).toEqual(["a", "c"]);
  expect(placed.get("c")?.side).toBe("below");
  expect(placeNames([name("off", -5)], frame).size).toBe(0);
});

it("goes through the three levels, and names more the closer it is", async () => {
  reduced = true; // no flight: the view is there at once
  open();
  const sheet = () => document.querySelector<HTMLElement>(".pm-sheet");
  const names = (kind: string) =>
    document.querySelectorAll(`[data-name='${kind}']`).length;
  await waitFor(() => expect(names("water")).toBeGreaterThan(0));
  expect(sheet()?.dataset.level).toBe("valley");
  expect([names("hut"), names("lift")]).toEqual([0, 0]);
  fireEvent.click(screen.getByRole("button", { name: "Area" }));
  expect(sheet()?.dataset.level).toBe("area");
  await waitFor(() => expect(names("hut")).toBeGreaterThan(0));
  fireEvent.click(
    labels().find((l) => l.dataset.parchmentResort === "goryu") as HTMLElement,
  );
  await waitFor(() => expect(sheet()?.dataset.level).toBe("resort"));
  await waitFor(() => expect(names("lift")).toBeGreaterThan(2));
  fireEvent.click(screen.getByRole("button", { name: "Whole valley" }));
  expect(sheet()?.dataset.level).toBe("valley");
});
