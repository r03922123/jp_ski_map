import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  HAKUBA_STATION,
  isNearHakuba,
  RightNowHome,
} from "@/components/RightNowHome";
import { reportedSnow } from "./fixtures/snow";

const inMinutes = (min: number) =>
  new Date(Date.now() + min * 60_000).toISOString();
const bus = (min: number, trip: string) => ({
  resortId: "happo-one",
  routeId: "v2",
  trip,
  boardStopId: "stop-jr-hakuba",
  boardStopName: "JR Hakuba Station",
  walkS: 20,
  departsAt: inMinutes(min),
});
const ANSWERS: Record<string, unknown> = {
  "/api/bus/options": {
    status: "ok",
    resorts: [{ options: [bus(-2, "gone"), bus(12, "a"), bus(32, "b")] }],
  },
  "/api/bus/map": { type: "FeatureCollection", features: [] },
  "/api/weather": { asOf: inMinutes(0), radar: null, resorts: [] },
  "/api/snow/resorts": [reportedSnow()],
};

afterEach(() => vi.unstubAllGlobals());

it("leads each departure with minutes, once the buses have loaded", async () => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = String(url).split("?")[0];
      return new Response(JSON.stringify(ANSWERS[path] ?? {}), {
        status: path in ANSWERS ? 200 : 404,
      });
    }),
  );
  const noop = () => {};
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <RightNowHome
        origin={HAKUBA_STATION.coord}
        usingFallback
        resorts={[]}
        myHotel={null}
        onSelectResort={noop}
        onOpenBus={noop}
        onOpenSkiToday={noop}
        onOpenFoodNearby={noop}
        onOpenMyHotel={noop}
      />
    </QueryClientProvider>,
  );

  // it hung on "Loading departures…": the unused fallback query never starts
  expect(await screen.findByText(/^in 1[12] min$/)).toBeInTheDocument();
  expect(container.querySelectorAll("[data-departure-mins]")).toHaveLength(2);
  expect(screen.queryByText("Loading departures…")).not.toBeInTheDocument();
});

it("takes a position in the valley as the start, not one in Tokyo", () => {
  expect(isNearHakuba({ lat: 36.866, lng: 137.866 })).toBe(true); // Cortina side
  expect(isNearHakuba({ lat: 35.68, lng: 139.77 })).toBe(false);
});
