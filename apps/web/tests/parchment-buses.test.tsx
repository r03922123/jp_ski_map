import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BusDots, BusDotsKey } from "@/components/parchment/BusDots";
import type { BusFeature } from "@/components/parchment/live";
import { toSheet } from "@/components/parchment/project";

const FEATURES = [
  {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [137.84, 36.7],
        [137.86, 36.7],
      ],
    },
    properties: { routeId: "v2", shapeId: "s", color: "#123456" },
  },
] as unknown as BusFeature[];
const RUN = {
  routeId: "v2",
  lineId: "line-v",
  shapeId: "s",
  toward: "Cortina",
  towardJa: null,
  start: "Hakuba Station",
  startJa: null,
  stops: [
    { stopId: "a", atS: 8 * 3600, along: 0, printed: true },
    { stopId: "b", atS: 9 * 3600, along: 1, printed: true },
  ],
};
const VIEW = { ...toSheet({ lat: 36.7, lng: 137.85 }), k: 1 };
const FRAME = { width: 400, height: 400 };

let features = FEATURES;
const show = async (
  clock: string,
  only: string | null = null,
  named = true,
) => {
  vi.setSystemTime(new Date(`2026-12-29T${clock}+09:00`));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BusDots
        features={features}
        view={VIEW}
        frame={FRAME}
        only={only}
        named={named}
        still={false}
      />
      <BusDotsKey features={features} only={only} still={false} />
    </QueryClientProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(50));
};
const dots = () => document.querySelectorAll<HTMLElement>("[data-bus-dot]");

beforeEach(() => {
  features = FEATURES;
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ runs: [RUN] })),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("puts a named dot where the timetable has the bus, and it moves on", async () => {
  await show("08:30:00");
  expect(dots()).toHaveLength(1);
  expect(dots()[0]).toHaveTextContent("V2");
  const left = Number.parseFloat(dots()[0].style.left);
  expect(left).toBeCloseTo(200, 0); // half the hour, half the road: the frame's middle
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(Number.parseFloat(dots()[0].style.left)).toBeGreaterThan(left);
  expect(screen.getByText(/by timetable/)).toBeInTheDocument();
});

it("keeps the names off the whole valley, where they would hide the map", async () => {
  await show("08:30:00", null, false);
  expect(dots()).toHaveLength(1);
  expect(dots()[0]).toHaveTextContent("");
});

it("has only the chosen line's buses while a line is chosen", async () => {
  await show("08:30:00", "v2");
  expect(dots()).toHaveLength(1);
});

it("has no dot, and no word of one, for a chosen line without a bus", async () => {
  await show("08:30:00", "v4");
  expect(dots()).toHaveLength(0);
  expect(document.querySelector("[data-bus-key]")).toBeNull();
});

it("doesn't name a next bus while the roads are missing: some may be on the way", async () => {
  features = [];
  await show("07:00:00");
  expect(document.querySelector("[data-bus-key]")).toBeNull();
});

it("says when the next bus sets out while none is on the road", async () => {
  await show("07:00:00");
  expect(dots()).toHaveLength(0);
  expect(screen.getByText("Next bus: 08:00, V2")).toBeInTheDocument();
});

it("says nothing of buses when the timetable can't be had", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 503 })),
  );
  await show("08:30:00");
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(dots()).toHaveLength(0);
  expect(document.querySelector("[data-bus-key]")).toBeNull();
});
