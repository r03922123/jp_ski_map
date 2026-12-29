import { readFileSync } from "node:fs";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LineStops } from "@/components/parchment/live";
import { ParchmentMap } from "@/components/parchment/ParchmentMap";
import {
  changesOf,
  legOf,
  type Ride,
  shapeOf,
} from "@/components/parchment/trip";
import type { Resort } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";

// SPEC-parchment-map, "A shuttle trip". Every answer of the API is fixed here.
vi.mock("@/components/parchment/fonts", () => ({
  display: { variable: "" },
  text: { variable: "" },
}));

const RESORTS: Resort[] = JSON.parse(
  readFileSync("../../data/resorts.json", "utf8"),
);
const PDF = "https://example.org/timetable.pdf";
const STOPS = {
  cortina: ["Cortina stop", "コルチナ停", 137.888, 36.777],
  iwatake: ["Iwatake stop", "岩岳停", 137.858, 36.717],
  happo: ["Happo Terminal", "八方ターミナル", 137.8456, 36.7015],
  nakiyama: ["Nakiyama", "名木山", 137.84, 36.699],
  jigatake: ["Jigatake stop", "爺ガ岳停", 137.803, 36.558],
} as const;
type StopId = keyof typeof STOPS;
const coordOf = (id: StopId) => ({ lng: STOPS[id][2], lat: STOPS[id][3] });

const walk = (slowS = 0, over = {}) => ({
  kind: "walk-estimate" as const,
  fastS: Math.round(slowS * 0.7),
  slowS,
  durationS: slowS,
  distanceM: slowS,
  source: "flat" as const,
  ...over,
});
function ride(
  routeId: string,
  [board, departs]: [StopId, string],
  [alight, arrives]: [StopId, string],
  over: Partial<Ride> = {},
): Ride {
  const at = (time: string) => ({
    kind: "scheduled" as const,
    at: `2026-12-29T${time}:00+09:00`,
    source: "timetable" as const,
  });
  const stop = (id: StopId) => ({
    id,
    name: STOPS[id][0],
    coord: coordOf(id),
  });
  return {
    lineId: "line-v",
    routeId,
    routeName: routeId,
    adultJpy: 1000,
    freeWithPass: true,
    directionId: "south",
    trip: 1,
    walk: walk(),
    board: stop(board),
    alight: stop(alight),
    departs: at(departs),
    arrives: at(arrives),
    sourceUrl: PDF,
    ...over,
  };
}
const V2 = ride("v2", ["cortina", "10:10"], ["happo", "10:50"]);
const V1 = ride("v1", ["happo", "11:20"], ["jigatake", "12:28"]);
const answer = (rides: Ride[], over = {}) => ({
  status: "ok",
  code: null,
  message: null,
  nextServiceDate: "2026-12-30",
  nearestServiceDate: null,
  walk: null,
  journeys: rides.length
    ? [
        {
          leaves: {},
          rides,
          walkToPlace: walk(),
          arrives: {},
          changes: rides.length - 1,
          manyChanges: false,
        },
      ]
    : [],
  ...over,
});
const lineOf = (routeId: string, stops: StopId[], over = {}) =>
  ({
    routeId,
    lineId: "line-v",
    freeWithPass: true,
    adultJpy: 1000,
    sourceUrl: PDF,
    directions: [
      {
        id: "south",
        stops: stops.map((stopId) => ({
          stopId,
          name: STOPS[stopId][0],
          rule: "board_and_alight",
          first: "08:00",
          last: "16:00",
        })),
      },
    ],
    ...over,
  }) as unknown as LineStops;
const road = (shapeId: string, routeId: string, stops: StopId[]) => ({
  properties: { shapeId, routeId },
  geometry: {
    type: "LineString",
    coordinates: stops.map((id) => [coordOf(id).lng, coordOf(id).lat]),
  },
});
const V2_STOPS: StopId[] = ["cortina", "iwatake", "happo", "nakiyama"];
const V1_STOPS: StopId[] = ["happo", "nakiyama", "jigatake"];
const buses = (...roads: ReturnType<typeof road>[]) => ({
  features: [
    ...roads,
    ...Object.entries(STOPS).map(([stopId, [name, nameJa, lng, lat]]) => ({
      properties: { stopId, name, nameJa },
      geometry: { type: "Point", coordinates: [lng, lat] },
    })),
  ],
});

let answers: Record<string, unknown>;
let reduced: boolean;
let phone: boolean;
let asked: string[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T00:40:00Z") });
  window.localStorage.clear();
  window.history.replaceState(null, "", "/parchment");
  reduced = false;
  phone = false;
  asked = [];
  answers = {
    "/api/resorts": RESORTS,
    "/api/snow/resorts": [],
    "/api/weather": { resorts: [] },
    "/api/bus/map": buses(
      road("line-v-v2-peak-south-via-jr", "v2", ["cortina", "nakiyama"]),
      road("line-v-v2-peak-south", "v2", V2_STOPS),
      road("line-v-v1-south", "v1", V1_STOPS),
    ),
    "/api/bus/lines/v2": lineOf("v2", V2_STOPS),
    "/api/bus/lines/v1": lineOf("v1", V1_STOPS),
    "/api/bus/journeys": answer([V2, V1]),
  };
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const body = answers[url.split("?")[0]];
    return new Response(JSON.stringify(body ?? { error: "down" }), {
      status: body ? 200 : 502,
    });
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") ? reduced : phone,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BOTH = { initialFrom: "cortina", initialTo: "jigatake" };
function open(props: Partial<Parameters<typeof ParchmentMap>[0]> = BOTH) {
  const client = new QueryClient({
    // the app's own network mode (Providers.tsx)
    defaultOptions: { queries: { retryDelay: 0, networkMode: "offlineFirst" } },
  });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ParchmentMap initialOpen initialResort={null} {...props} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const all = (what: string) => [...document.querySelectorAll<HTMLElement>(what)];
const one = (what: string) => all(what)[0] ?? null;
const words = () =>
  waitFor(() => {
    const trip = one("[data-trip]");
    if (!trip) throw new Error("no trip in words");
    return trip;
  });
const status = () => one("[data-trip-status]");
const journeys = () =>
  asked
    .filter((u) => u.startsWith("/api/bus/journeys"))
    .map((u) => new URL(u, "http://x").searchParams);
const choose = (end: "from" | "to", id: string) =>
  fireEvent.change(one(`[data-trip-end='${end}']`), { target: { value: id } });

describe("a trip with a change", () => {
  it.each([
    ["en", "Wait 30 min", "Happo Terminal", "¥1,000 an adult"],
    ["ja", "待ち時間 30分", "八方ターミナル", "大人1,000円"],
  ])("is in ink and in words: %s", async (locale, wait, stop, fare) => {
    window.localStorage.setItem("hakuba:locale", locale);
    open();
    const trip = await words();
    await waitFor(() => expect(trip).toHaveTextContent(wait));
    expect(all("[data-trip] time").map((x) => x.textContent)).toEqual([
      "10:10",
      "10:50",
      "11:20",
      "12:28",
    ]);
    expect(one("[data-trip-wait]")).toHaveTextContent(stop);
    expect(status()).toHaveTextContent("10:10 → 12:28");
    // on the map: both rides, unlike each other without their colour, their lines and the wait
    await waitFor(() => expect(all("[data-trip-ride]")).toHaveLength(2));
    const dashes = all("[data-trip-ride]").map((p) =>
      p
        .getAttribute("stroke-dasharray")
        ?.split(" ")
        .map((d) => Number(d) / Number(p.getAttribute("stroke-width"))),
    );
    expect(dashes[0]).not.toEqual(dashes[1]);
    expect(one("[data-name='wait']")).toHaveTextContent(wait);
    expect(all("[data-name='ride']").map((n) => n.textContent)).toEqual([
      "V2",
      "V1",
    ]);
    // a fare for each ride, no sum; each ride has its source
    expect(all("[data-trip-leg]")).toHaveLength(2);
    for (const leg of all("[data-trip-leg]")) {
      expect(leg).toHaveTextContent(fare);
      expect(leg.querySelector("a")).toHaveAttribute("href", PDF);
    }
    expect(trip).not.toHaveTextContent("2,000");
    expect(
      trip.querySelector("a[href*='access_en/shuttlebus_en']"),
    ).not.toBeNull();
  });

  it("is asked for from now in Hakuba, and only with both ends", async () => {
    open({});
    await waitFor(() =>
      expect(all("[data-trip-end='from'] option")).toHaveLength(11),
    );
    choose("from", "cortina");
    expect(window.location.search).toBe("?from=cortina");
    await waitFor(() => expect(one("[data-parchment-line]")).not.toBeNull());
    expect(journeys()).toHaveLength(0);
    expect(asked.some((u) => u.startsWith("/api/bus/lines"))).toBe(false);
    choose("to", "jigatake");
    await words();
    expect(window.location.search).toBe("?from=cortina&to=jigatake");
    expect(journeys()).toHaveLength(1);
    const [{ lat, lng }] = [
      RESORTS.find((r) => r.id === "cortina")?.accessPoints[0].coord ?? {
        lat: 0,
        lng: 0,
      },
    ];
    expect(journeys()[0].get("from")).toBe(`${lat},${lng}`);
    expect(journeys()[0].get("at")).toBe("2026-12-29T09:40:00+09:00");
  });

  it("walks its whole way twice, from ride to ride", async () => {
    open();
    await words();
    await waitFor(() => expect(one("[data-footprints='trip']")).not.toBeNull());
    // a bear walks it: four toes to each print
    for (const print of document.querySelectorAll("[data-footprint]")) {
      expect(print.querySelectorAll("[data-toe]")).toHaveLength(4);
    }
    const step = one("[data-footprints] animateMotion");
    expect(step?.getAttribute("repeatCount")).toBe("2");
    expect(step?.getAttribute("path")?.match(/M/g)).toHaveLength(2);
    expect(one("[data-trip]")?.parentElement).toHaveTextContent(
      "They don't track a bus",
    );
  });

  it("is drawn in full without footprints under reduced motion", async () => {
    reduced = true;
    open();
    await words();
    await waitFor(() => expect(all("[data-trip-ride]")).toHaveLength(2));
    expect(one("[data-footprints]")).toBeNull();
    expect(document.body).not.toHaveTextContent("Footprints");
  });

  it("gives way to a chosen line, and takes its place", async () => {
    open();
    await words();
    fireEvent.click(await screen.findByRole("button", { name: "V2" }));
    expect(one("[data-trip]")).toBeNull();
    expect(one("[data-trip-ride]")).toBeNull();
    expect(window.location.search).toBe("");
    await waitFor(() => expect(one("[data-chosen-line='v2']")).not.toBeNull());
    choose("from", "cortina");
    choose("to", "jigatake");
    expect(one("[data-chosen-line]")).toBeNull();
    await words();
  });
});

it("shows a direct trip, with an estimate and a free ride called so", async () => {
  answers["/api/bus/journeys"] = answer([
    {
      ...V2,
      arrives: { ...V2.arrives, source: "road-estimate" },
      walk: walk(600),
    },
  ]);
  answers["/api/bus/lines/v2"] = lineOf("v2", V2_STOPS, { adultJpy: 0 });
  open();
  const trip = await words();
  expect(status()).toHaveTextContent("no change");
  expect(status()).toHaveTextContent("10:10 → 10:50 (estimate)");
  expect(one("[data-trip-wait]")).toBeNull();
  expect(one("[data-name='wait']")).toBeNull();
  expect(trip).toHaveTextContent("10:50 (estimate) Happo Terminal");
  expect(trip).not.toHaveTextContent("10:10 (estimate)");
  expect(trip).toHaveTextContent("Walk 10 min to Cortina stop.");
  expect(one("[data-trip-leg]")).toHaveTextContent("Free · V2 timetable");
  await waitFor(() => expect(all("[data-trip-ride]")).toHaveLength(1));
});

it.each([
  [
    "has no road on the map",
    () => {
      answers["/api/bus/map"] = buses(
        // the other way south must not stand in for it
        road("line-v-v2-peak-south-via-jr", "v2", V2_STOPS),
        road("line-v-v1-south", "v1", V1_STOPS),
      );
    },
  ],
  [
    "has a line whose stops can't be read",
    () => delete answers["/api/bus/lines/v2"],
  ],
])("says so when a ride %s, and draws no line for it", async (_, breakIt) => {
  breakIt();
  open();
  await words();
  await waitFor(() => expect(all("[data-not-drawn]")).toHaveLength(1));
  expect(one("[data-trip-leg='v2']")).toHaveTextContent("can't be drawn");
  expect(all("[data-trip-ride]").map((p) => p.dataset.tripRide)).toEqual(["1"]);
  expect(all("[data-trip] time")).toHaveLength(4);
  expect(one("[data-footprints]")).toBeNull();
});

it("offers the next service day from 08:00 once the last bus has gone", async () => {
  answers["/api/bus/journeys"] = answer([], { code: "SERVICE_ENDED" });
  open();
  const next = await screen.findByRole("button", {
    name: "Show Wed 30 Dec from 08:00",
  });
  expect(status()).toHaveTextContent(
    "No shuttle trip left on Tue 29 Dec after 09:40.",
  );
  expect(one("[data-trip]")).toBeNull();
  answers["/api/bus/journeys"] = answer([V2, V1]);
  fireEvent.click(next);
  expect(status()).not.toHaveTextContent("No shuttle trip left");
  expect(status()).toHaveFocus();
  await words();
  expect(journeys().at(-1)?.get("at")).toBe("2026-12-30T08:00:00+09:00");
});

it.each([
  [{ status: "no_service", code: "NO_DATA" }, "No shuttle service on Tue 29"],
  [{ status: "awaiting_review", code: "NO_DATA" }, en.awaitingReview],
  [{}, "No shuttle trip between these two on Tue 29 Dec."],
])("says which it is when there is no trip: %o", async (over, said) => {
  answers["/api/bus/journeys"] = answer([], over);
  open();
  await waitFor(() => expect(status()).toHaveTextContent(said));
  expect(one("[data-trip]")).toBeNull();
});

it("takes the old trip away when the next answer fails, and can ask again", async () => {
  open();
  await words();
  await waitFor(() => expect(all("[data-trip-ride]")).toHaveLength(2));
  delete answers["/api/bus/journeys"];
  choose("to", "goryu");
  // gone at once, not only when the answer is in
  expect(one("[data-trip]")).toBeNull();
  expect(one("[data-trip-ride]")).toBeNull();
  expect(
    await screen.findByText(/Couldn't load the shuttle trip/),
  ).toBeVisible();
  expect(status()).toBeEmptyDOMElement();
  answers["/api/bus/journeys"] = answer([V2]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await words();
  expect(screen.queryByText(/Couldn't load the shuttle trip/)).toBeNull();
});

it("says so when there is no network, and asks again once there is", async () => {
  open();
  await words();
  const online = answers["/api/bus/journeys"];
  delete answers["/api/bus/journeys"];
  onlineManager.setOnline(false);
  choose("to", "goryu");
  expect(
    await screen.findByText(/Couldn't load the shuttle trip/),
  ).toBeVisible();
  expect(one("[data-trip]")).toBeNull();
  answers["/api/bus/journeys"] = online;
  onlineManager.setOnline(true);
  await words();
});

it("keeps no old trip when looking again without a network", async () => {
  answers["/api/bus/journeys"] = answer([
    ride("v2", ["cortina", "09:30"], ["happo", "10:10"]),
  ]);
  open();
  const again = await screen.findByRole("button", {
    name: "Look again from now",
  });
  delete answers["/api/bus/journeys"];
  onlineManager.setOnline(false);
  fireEvent.click(again);
  expect(status()).toHaveFocus();
  expect(
    await screen.findByText(/Couldn't load the shuttle trip/),
  ).toBeVisible();
  expect(one("[data-trip]")).toBeNull();
  expect(one("[data-trip-ride]")).toBeNull();
});

it("says that the first bus has left, and looks again from now", async () => {
  answers["/api/bus/journeys"] = answer([
    ride("v2", ["cortina", "09:30"], ["happo", "10:10"]),
  ]);
  open();
  const again = await screen.findByRole("button", {
    name: "Look again from now",
  });
  expect(status()).toHaveTextContent("the first bus has left");
  answers["/api/bus/journeys"] = answer([V2]);
  fireEvent.click(again);
  await waitFor(() => expect(status()).toHaveTextContent("10:10 → 10:50"));
  expect(screen.queryByRole("button", { name: /Look again/ })).toBeNull();
});

it("ignores an id it doesn't know, and the same resort twice", async () => {
  const { unmount } = open({ initialFrom: "niseko", initialTo: "jigatake" });
  await waitFor(() =>
    expect(one("[data-trip-end='to']")).toHaveValue("jigatake"),
  );
  expect(one("[data-trip-end='from']")).toHaveValue("");
  unmount();
  open({ initialFrom: "goryu", initialTo: "goryu" });
  await waitFor(() =>
    expect(one("[data-trip-end='from']")).toHaveValue("goryu"),
  );
  expect(one("[data-trip-end='to']")).toHaveValue("");
  expect(journeys()).toHaveLength(0);
});

it("keeps the trip of the address beside a resort, folded or not", async () => {
  window.history.replaceState(
    null,
    "",
    "?resort=goryu&from=cortina&to=jigatake",
  );
  open({ ...BOTH, initialOpen: false, initialResort: "goryu" });
  const kept = Object.fromEntries(
    all("input[type=hidden]").map((i) => [
      (i as HTMLInputElement).name,
      (i as HTMLInputElement).value,
    ]),
  );
  expect(kept).toEqual({
    open: "1",
    resort: "goryu",
    from: "cortina",
    to: "jigatake",
  });
  fireEvent.click(screen.getByRole("button", { name: "Skip reveal" }));
  await words();
  expect(one("[data-ink-card='goryu']")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(window.location.search).toBe("?from=cortina&to=jigatake");
  expect(one("[data-trip]")).not.toBeNull();
});

it("is a trip or a card on a phone: opening the one closes the other", async () => {
  phone = true;
  const search = "?resort=goryu&from=cortina&to=jigatake";
  window.history.replaceState(null, "", search);
  // an address with both shows the trip
  open({ ...BOTH, initialResort: "goryu" });
  await words();
  expect(one("[data-ink-card]")).toBeNull();
  // putting the trip away doesn't bring the hidden card up
  choose("to", "");
  expect(one("[data-ink-card]")).toBeNull();
  expect(window.location.search).toBe("?from=cortina");
  choose("to", "jigatake");
  await words();
  const goryu = () =>
    one("[data-parchment-resort='goryu']") as HTMLButtonElement;
  fireEvent.click(goryu());
  expect(one("[data-ink-card='goryu']")).not.toBeNull();
  expect(one("[data-trip]")).toBeNull();
  expect(one("[data-trip-ride]")).toBeNull();
  expect(window.location.search).toBe("?resort=goryu");
  // half a choice covers nothing yet; the whole trip closes the card
  choose("from", "cortina");
  expect(one("[data-ink-card='goryu']")).not.toBeNull();
  choose("to", "jigatake");
  expect(one("[data-ink-card]")).toBeNull();
  await words();
  expect(window.location.search).toBe("?from=cortina&to=jigatake");
});

it("takes the same trip again after the page put it away, in Safari too", async () => {
  // Safari says nothing of a choice equal to the last one made by hand in that box, though
  // the page has emptied the box since
  const last = new WeakMap<HTMLElement, string>();
  const byHand = (end: "from" | "to", id: string) => {
    const box = one(`[data-trip-end='${end}']`) as HTMLElement;
    if (last.get(box) === id) return;
    last.set(box, id);
    choose(end, id);
  };
  const again = async () => {
    byHand("from", "cortina");
    byHand("to", "jigatake");
    await words();
  };
  phone = true;
  open({});
  await screen.findByRole("button", { name: "V2" });
  await again();
  const box = one("[data-trip-end='from']");
  fireEvent.click(one("[data-parchment-resort='goryu']") as HTMLButtonElement);
  expect(one("[data-trip]")).toBeNull();
  await again();
  expect(one("[data-trip-end='from']")).not.toBe(box);
  fireEvent.click(screen.getByRole("button", { name: "V2" }));
  expect(one("[data-trip]")).toBeNull();
  await again();
});

describe("a ride's road", () => {
  const p = (x: number, y = 0) => ({ x, y });
  it("is the direction's own, whatever the season's variant", () => {
    const shapes = ["peak-south-via-jr", "peak-south", "late-south"].map(
      (end) => ({ shapeId: `line-v-v2-${end}`, routeId: "v2", points: [] }),
    );
    expect(shapeOf(shapes, "v2", "south")?.shapeId).toBe(
      "line-v-v2-peak-south",
    );
    expect(shapeOf(shapes, "v2", "south-via-jr")?.shapeId).toBe(
      "line-v-v2-peak-south-via-jr",
    );
    expect(shapeOf(shapes, "v1", "south")).toBeNull();
  });

  it("is cut at the right pass of a place the line goes by twice", () => {
    // the road passes "happo" at 10 without a stop, and stops there on the way back
    const points = [0, 10, 20, 30, 20, 10.5, 0].map((x, i) =>
      p(x, i > 3 ? 1 : 0),
    );
    const at: Record<string, { x: number; y: number }> = {
      cortina: p(0),
      iwatake: p(30),
      happo: p(10),
    };
    const leg = legOf(
      V2,
      lineOf("v2", ["cortina", "iwatake", "happo"]),
      [{ shapeId: "line-v-v2-south", routeId: "v2", points }],
      (id) => at[id],
    );
    expect(leg?.points).toEqual(points.slice(0, 6));
    expect(leg?.stops).toHaveLength(3);
  });

  it("leaves the shorter wait after the slower walk", () => {
    const other = ride("v1", ["nakiyama", "11:20"], ["jigatake", "12:28"], {
      walk: walk(400, { fastS: 280, durationS: null }),
    });
    expect(changesOf([V2, other])).toMatchObject([{ walkS: 400, waitMin: 23 }]);
    expect(changesOf([V2, V1])).toMatchObject([{ walkS: 0, waitMin: 30 }]);
    expect(changesOf([V2])).toEqual([]);
  });
});
