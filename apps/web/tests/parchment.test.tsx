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
import { ParchmentMap } from "@/components/parchment/ParchmentMap";
import { projector } from "@/components/parchment/project";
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
  const toSheet = projector(at);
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

  const steps = walk(100, [0, 50]);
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
  expect(walk(0, [])).toBeNull();
});
