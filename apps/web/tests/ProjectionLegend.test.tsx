import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectionLegend } from "@/components/ProjectionLegend";
import {
  busMapQuery,
  busRunsQuery,
  type HourForecast,
  type Resort,
  type ResortWeather,
} from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";

const AT = "2026-12-23T08:00:00+09:00";
const snow = [
  {
    resortId: "happo-one",
    newSnowCm: 4,
    newSnowSource: "Open-Meteo model estimate",
    newSnowAsOf: AT,
    lifts: null,
  },
] as unknown as ResortSnow[];
const hour = (at: string, altitudeDeg: number): HourForecast => ({
  at,
  tempC: null,
  snowCm: null,
  windMs: null,
  weatherCode: null,
  sun: { azimuthDeg: 134, altitudeDeg },
});

// Hakuba Station to Happo: a road on the table, and one bus on it from 08:00 to 08:20
const queries = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, queryFn: () => null } },
  });
  client.setQueryData(busMapQuery.queryKey, {
    features: [
      {
        geometry: {
          type: "LineString",
          coordinates: [
            [137.863, 36.696],
            [137.837, 36.702],
          ],
        },
        properties: { shapeId: "v2-north", routeId: "v2", color: "#0B3C5D" },
      },
    ],
  });
  client.setQueryData(busRunsQuery("2026-12-23").queryKey, {
    day: "2026-12-23",
    runs: [
      {
        routeId: "v2",
        lineId: "line-v",
        shapeId: "v2-north",
        toward: "Happo",
        towardJa: null,
        start: "Hakuba Station",
        startJa: "白馬駅",
        stops: [
          { stopId: "x", atS: 8 * 3600, along: 0, printed: true },
          { stopId: "x", atS: 8 * 3600 + 1200, along: 1, printed: true },
        ],
      },
    ],
  });
  return client;
};

const onShow = vi.fn();
const onSnowDay = vi.fn();
const onSelectResort = vi.fn();
const days = [
  {
    date: "2026-12-24",
    part: "whole" as const,
    since: "2026-12-23T20:00:00+09:00",
    byResort: new Map([["happo-one", { low: 14, high: 55 }]]),
    from: [
      { source: "Weathernews forecast", at: AT },
      { source: "Open-Meteo model estimate", at: AT },
    ],
  },
];

function legend(
  shown: "air" | "snow" | "lifts" | "buses" | "sun",
  at = 0,
  snowDay: string | null = null,
  more: Partial<Parameters<typeof ProjectionLegend>[0]> = {},
) {
  render(
    <QueryClientProvider client={queries()}>
      <ProjectionLegend
        shown={shown}
        onShow={onShow}
        resorts={
          [
            {
              id: "happo-one",
              name: {
                en: "Hakuba Happo-One Snow Resort",
                ja: "白馬八方尾根スキー場",
              },
            },
          ] as Resort[]
        }
        onSelectResort={onSelectResort}
        snowDays={days}
        snowDay={snowDay}
        onSnowDay={onSnowDay}
        snow={snow}
        weather={[
          {
            weatherCode: 400,
            windSpeedMs: 4,
            windDirDeg: 300,
          } as ResortWeather,
        ]}
        weatherAt={AT}
        // UTC, as another server might write it: the card shows Hakuba's clock
        hours={[hour("2026-12-22T23:00:00Z", 13.6), hour(AT, -4)]}
        hour={at}
        onHour={vi.fn()}
        hoursSource="Weathernews forecast"
        hoursAsOf={AT}
        onClose={vi.fn()}
        {...more}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole("region");
}

describe("the table's legend (SPEC-hakuba-table T3)", () => {
  it("labels a model's new snow as an estimate, and has a colour for no data", () => {
    const card = legend("snow");
    expect(card).toHaveTextContent("Model estimate");
    expect(card).toHaveTextContent("—");
  });

  it("names no source for lifts nobody reported", () => {
    const card = legend("lifts");
    expect(card).toHaveTextContent("No report");
    expect(card).not.toHaveTextContent("hakubavalley.com");
  });

  it("says that the weather is a forecast, and whose", () => {
    const card = legend("air");
    expect(card).toHaveTextContent("snow · Wind 4 m/s");
    expect(card).toHaveTextContent("forecast for this hour");
    expect(card).toHaveTextContent("Weathernews");
  });

  describe("the shuttles", () => {
    afterEach(() => vi.useRealTimers());
    const at = (iso: string) => {
      vi.useFakeTimers({ now: new Date(iso) });
      return legend("buses");
    };

    it("counts the buses the timetable has on the table, and says it is no GPS", () => {
      const card = at("2026-12-23T08:10:00+09:00");
      expect(card).toHaveTextContent("1 on the table now");
      expect(card).toHaveTextContent("not by GPS");
    });

    it("says when the next one sets out", () => {
      expect(at("2026-12-23T07:00:00+09:00")).toHaveTextContent(
        "Next: V2 from Hakuba Station at 08:00",
      );
    });

    it("says when the day's last has gone", () => {
      expect(at("2026-12-23T21:00:00+09:00")).toHaveTextContent(
        "No more timed shuttles today",
      );
    });

    it("without the day's runs, says that the lights are not buses", () => {
      expect(at("2026-12-24T08:10:00+09:00")).toHaveTextContent(
        "not where a bus is now",
      );
    });
  });

  it("gives the sun the API sent for the hour, in Hakuba time", () => {
    const card = legend("sun");
    expect(card).toHaveTextContent("08:00");
    expect(card).toHaveTextContent("Sun 14° up in the south-east");
    // no weather code: no weather, and no source for one
    expect(card).not.toHaveTextContent("Weathernews");
  });

  it("says when the sun is down", () => {
    expect(legend("sun", 1)).toHaveTextContent("Sun below the horizon");
  });

  it("changes to another layer in one press, and marks the one shown", () => {
    const layers = within(legend("snow")).getByRole("group", {
      name: "On the table",
    });
    expect(
      within(layers).getByRole("button", { name: "New snow" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(layers).getByRole("button", { name: "Shuttles" }));
    expect(onShow).toHaveBeenCalledWith("buses");
  });

  it("names where the most snow is, marked as an estimate, and opens it", () => {
    const most = within(legend("snow")).getByRole("button", {
      name: /Happo-One/,
    });
    expect(most).toHaveTextContent("4 cm est.");
    fireEvent.click(most);
    expect(onSelectResort).toHaveBeenCalledWith("happo-one");
  });

  it("shows a coming day as a range, with each forecast behind it", () => {
    const card = legend("snow", 0, "2026-12-24");
    expect(card).toHaveTextContent("the part under way from 20:00");
    expect(card).toHaveTextContent("14–55 cm");
    expect(card).toHaveTextContent("Weathernews");
    expect(card).toHaveTextContent("Open-Meteo");
    fireEvent.click(within(card).getByRole("button", { name: "Last 24 h" }));
    expect(onSnowDay).toHaveBeenCalledWith(null);
  });

  it("on another resort's table offers no buses, and says what its numbers are", () => {
    const elsewhere = {
      openSource: { source: "Reported depth (Weathernews)", at: AT },
    };
    const card = legend("lifts", 0, null, { elsewhere });
    expect(card).toHaveAccessibleName("Runs open now");
    expect(card).toHaveTextContent("Not which runs or lifts");
    expect(card).toHaveTextContent(/Checked · Weathernews/);
    expect(card).not.toHaveTextContent(/Updated · Weathernews/);
    const names = within(card)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).not.toContain("Shuttles");
    expect(names).toContain("Runs open now");
    cleanup();
    expect(legend("snow", 0, null, { elsewhere })).toHaveTextContent(
      "Nobody reports new snow for resorts outside Hakuba",
    );
  });
});
