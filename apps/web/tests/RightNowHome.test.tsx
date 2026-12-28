import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { DepartureRow } from "@/components/DepartureRow";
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

it("shows the next departure, and the board behind it has the rest", async () => {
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
  const onOpenBus = vi.fn();
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <RightNowHome
        origin={HAKUBA_STATION.coord}
        from="station"
        resorts={[]}
        onSelectResort={noop}
        onOpenBus={onOpenBus}
      />
    </QueryClientProvider>,
  );

  // it hung on "Loading departures…": the unused fallback query never starts
  expect(await screen.findByText(/^in 1[12] min$/)).toBeInTheDocument();
  expect(container.querySelectorAll("[data-departure-mins]")).toHaveLength(1);
  expect(screen.getByText("1 min walk · from Hakuba Station")).toBeVisible();
  screen.getByRole("button", { name: "All buses" }).click();
  expect(onOpenBus).toHaveBeenCalledOnce();
  expect(screen.queryByText("Loading departures…")).not.toBeInTheDocument();
});

it("after the last bus, gives the next first one, and links the morning brief", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T20:00:00+09:00"));
  onTestFinished(() => void vi.useRealTimers());
  const first = { ...bus(0, "a"), departsAt: "2027-01-13T08:05:00+09:00" };
  const answers: Record<string, unknown> = {
    ...ANSWERS,
    "/api/bus/options": { status: "ok", resorts: [], nextFirstBus: first },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = String(url).split("?")[0];
      return new Response(JSON.stringify(answers[path] ?? {}), {
        status: path in answers ? 200 : 404,
      });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RightNowHome
        origin={HAKUBA_STATION.coord}
        from="station"
        resorts={[]}
        onSelectResort={() => {}}
        onOpenBus={() => {}}
      />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByText(
      "No more shuttles today. First tomorrow: 08:05, V2 from JR Hakuba Station",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Morning brief" })).toHaveAttribute(
    "href",
    "/today",
  );
});

it("takes a position in the valley as the start, not one in Tokyo", () => {
  expect(isNearHakuba({ lat: 36.866, lng: 137.866 })).toBe(true); // Cortina side
  expect(isNearHakuba({ lat: 35.68, lng: 139.77 })).toBe(false);
});

it("fades a bus that has just left, and offline shows clock times marked cached", () => {
  const row = (minutes: number) =>
    render(
      <DepartureRow
        minutes={minutes}
        clock="07:12"
        line="V2"
        lineColor="#0f766e"
        to="Happo-One"
        onClick={() => {}}
      />,
    ).container.querySelector("button");
  expect(row(12)).toHaveTextContent("in 12 minV2Happo-One07:12");
  const gone = row(-1);
  expect(gone).toHaveClass("opacity-40");
  expect(gone).toHaveTextContent(/^Left/);

  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  expect(row(12)).toHaveTextContent("07:12V2Happo-Onecached");
  online.mockRestore();
});
