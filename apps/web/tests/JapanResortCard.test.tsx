import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JapanResortCard } from "@/components/JapanResortCard";
import type { JapanResort, JapanSnow } from "@/lib/api";
import {
  indoor,
  japanForecast,
  japanSnow,
  niseko,
  unlisted,
} from "./japan-fixture";

const onFullChange = vi.fn();
function show(
  resort: JapanResort,
  snow: JapanSnow | undefined,
  failed = false,
  { full = false, answers = {} as Record<string, unknown> } = {},
) {
  // the forecast and the slope: down unless answered here
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const found = Object.entries(answers).find(([end]) => url.endsWith(end));
      return found
        ? Response.json(found[1])
        : new Response("{}", { status: 502 });
    }),
  );
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
      }
    >
      <JapanResortCard
        resort={resort}
        snow={snow}
        snowFailed={failed}
        onClose={() => {}}
        onTable={() => {}}
        full={full}
        onFullChange={onFullChange}
      />
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

const status = () =>
  document.querySelector("[data-runs-open]")?.getAttribute("data-runs-open");

describe("JapanResortCard", () => {
  it("gives each area's runs and depth, with the source of the number", () => {
    show(niseko, japanSnow, false, { full: true });
    expect(status()).toBe("partly_open");
    expect(screen.getByText("150–270")).toBeInTheDocument();
    expect(screen.getByText("Annupuri").closest("li")).toHaveTextContent(
      "AnnupuriSome runs open150 cm",
    );
    expect(document.querySelector("[data-japan-depth]")).toHaveTextContent(
      /Checked · Weathernews/,
    );
    expect(document.querySelector("[data-japan-depth]")).not.toHaveTextContent(
      /Updated/,
    );
    expect(screen.getByText("929 m (257–1186 m)")).toBeInTheDocument();
    expect(
      screen.getByText("Chair lift × 20, Gondola × 6"),
    ).toBeInTheDocument();
    expect(screen.getByText("67.8 km")).toBeInTheDocument();
  });

  it("shows the Weathernews check time on a status-only resort without depth", () => {
    const statusOnly: JapanSnow = {
      ...japanSnow,
      resorts: [
        {
          resortId: niseko.id,
          spots: [
            { spotId: "31603", status: "open", depthCm: null },
            { spotId: "31605", status: "open", depthCm: null },
          ],
        },
      ],
    };
    show(niseko, statusOnly);
    expect(status()).toBe("open");
    expect(document.querySelector("[data-japan-depth]")).toHaveTextContent("—");
    expect(document.body).toHaveTextContent(/Checked · Weathernews/);
    expect(document.body).not.toHaveTextContent(/Updated · Weathernews/);
  });

  it("a resort nobody reports on is unknown, not closed and not 0 cm", () => {
    show(unlisted, japanSnow, false, { full: true });
    expect(status()).toBe("unknown");
    expect(screen.getByText("Not known if open")).toBeInTheDocument();
    expect(document.querySelector("[data-no-reports]")).not.toBeNull();
    expect(document.querySelector("[data-japan-depth]")).toHaveTextContent("—");
    expect(document.body).not.toHaveTextContent(/\b0 cm/);
    // no website of its own: the map link still leads somewhere
    expect(screen.queryByText(/official site/i)).toBeNull();
    expect(document.body).not.toHaveTextContent(/website/i);
    expect(screen.getByRole("link", { name: /Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=35.48,136.02",
    );
  });

  it("says nothing of the runs while the reports load, and that they failed when they did", () => {
    const { unmount } = show(niseko, undefined);
    expect(status()).toBeUndefined();
    unmount();
    show(niseko, undefined, true);
    expect(status()).toBe("unknown");
    expect(
      screen.getByText("Couldn't load the snow reports."),
    ).toBeInTheDocument();
  });

  it("offers no 3D table and no parchment map where there is no slope", () => {
    const { unmount } = show(niseko, japanSnow);
    expect(screen.getByRole("button", { name: "See it in 3D" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Parchment map" })).toBeVisible();
    expect(document.querySelector("[data-no-terrain]")).toBeNull();
    unmount();
    show(indoor, japanSnow);
    expect(screen.queryByRole("button", { name: "See it in 3D" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Parchment map" })).toBeNull();
    expect(document.querySelector("[data-no-terrain]")).toHaveTextContent(
      "no slope here",
    );
  });

  it("opens from a list the browser kept from before the API sent flags", () => {
    const { flags: _, ...kept } = niseko;
    show(kept as JapanResort, japanSnow);
    expect(screen.getByRole("button", { name: "See it in 3D" })).toBeVisible();
  });

  it("says that the forecast failed", async () => {
    show(niseko, japanSnow, false, { full: true });
    expect(screen.getByText("Loading the forecast…")).toBeInTheDocument();
    expect(
      await screen.findByText("Couldn't load the forecast."),
    ).toBeInTheDocument();
  });

  it("says there is no forecast for an indoor slope and never asks for one", () => {
    show(indoor, japanSnow, false, { full: true });
    expect(document.querySelector("[data-no-forecast]")).toHaveTextContent(
      "There is no forecast for this resort.",
    );
    expect(screen.queryByText("Couldn't load the forecast.")).toBeNull();
    expect(screen.queryByText("Loading the forecast…")).toBeNull();
    const called = vi.mocked(fetch).mock.calls.map(([u]) => String(u));
    expect(called.some((u) => u.includes("/forecast"))).toBe(false);
  });

  const slope = {
    resortId: "niseko-united",
    points: [
      { distanceM: 0, elevationM: 261 },
      { distanceM: 2000, elevationM: 700 },
      { distanceM: 4000, elevationM: 1183 },
    ],
    lifts: [],
    source: "terrain",
    baseElevationM: 257,
    topElevationM: 1186,
    elevationSource: "Elevations from OpenSkiMap",
  };
  const answers = { "/forecast": japanForecast, "/profile": slope };

  it("gives new snow as an estimate, and opens to a full report as Hakuba's do", async () => {
    show(niseko, japanSnow, false, { answers });
    expect(await screen.findByText("17")).toBeInTheDocument();
    const fresh = document.querySelector("[data-snow-new]");
    expect(fresh).toHaveAttribute("data-snow-new", "model");
    expect(fresh).toHaveTextContent(/est\..*Open-Meteo/);
    expect(document.querySelector("[data-snow-bar]")).toBeNull(); // the half
    fireEvent.click(screen.getByRole("button", { name: "Full report" }));
    expect(onFullChange).toHaveBeenCalledWith(true);
  });

  it("the full report has the slope, the days before and what nobody publishes", async () => {
    show(niseko, japanSnow, false, { full: true, answers });
    expect(await screen.findByText(/Summit 1183 m/)).toBeInTheDocument();
    // the pin has both ends of the areas' depths, as the number at the top
    expect(screen.getByText("150–270 cm")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-snow-bar]")).toHaveLength(7);
    expect(document.querySelector("[data-lift-status]")).toHaveTextContent(
      "Nobody we read publishes how many lifts run here",
    );
    // what we don't have is one press away, in a tab of its own
    const site = within(
      document.querySelector("[data-lift-status]") as HTMLElement,
    ).getByRole("link", { name: /lift status, cameras.*official site/i });
    expect(site).toHaveAttribute("href", niseko.website);
    expect(site).toHaveAttribute("target", "_blank");
    expect(document.querySelector("[data-ski-day]")).not.toBeNull();
    const current = document.querySelector("[data-current-weather]");
    expect(current).toHaveTextContent("Weather this hour");
    expect(current).toHaveTextContent("cloudy");
    expect(current).toHaveTextContent("−13°");
    expect(current).toHaveTextContent("−8°");
    expect(current).toHaveTextContent("5 m/s (west)");
    expect(current).toHaveTextContent(/Forecast · Weathernews/);
  });

  it("shows Open-Meteo current weather separately from missing observations on an unlisted resort", async () => {
    const aibetsu = {
      ...unlisted,
      id: "aibetsu-family-ski-area",
      name: { en: "Aibetsu Family Ski Area", ja: "愛別町ファミリースキー場" },
      baseElevationM: 222,
      topElevationM: 281,
    };
    const modelOnly = {
      ...japanForecast,
      resortId: aibetsu.id,
      hoursSource: "Open-Meteo model estimate",
      hours: [
        {
          ...japanForecast.hours[0],
          tempC: -6,
          windMs: 7,
          weatherCode: 400,
        },
      ],
      wind: {
        speedMs: 7,
        fromDeg: 315,
        source: "Open-Meteo model estimate",
        asOf: japanForecast.hoursAsOf,
      },
      baseTemp: null,
    };
    show(aibetsu, japanSnow, false, {
      full: true,
      answers: { "/forecast": modelOnly },
    });
    const current = await screen.findByText("Weather this hour");
    const section = current.closest("section");
    expect(section).toHaveTextContent("snow");
    expect(section).toHaveTextContent("−6°");
    expect(section).toHaveTextContent("—");
    expect(section).toHaveTextContent("7 m/s (north-west)");
    expect(section).toHaveTextContent(/Model estimate · Open-Meteo/);
  });

  it("shares the address of the resort", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(niseko, japanSnow);
    fireEvent.click(screen.getByRole("button", { name: "Share this resort" }));
    expect(await screen.findByText(/copied/i)).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(
      `Niseko United · Reported depth 150–270 cm\n${window.location.origin}/?jp=niseko-united`,
    );
  });
});

it("states that adult prices are unverified outside the approved catalogue", () => {
  show(unlisted, japanSnow);
  expect(
    screen.getByText("Adult tickets · price unverified"),
  ).toBeInTheDocument();
});
