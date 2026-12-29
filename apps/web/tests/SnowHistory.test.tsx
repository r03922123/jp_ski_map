import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SnowHistory } from "@/components/SnowHistory";
import * as api from "@/lib/api";
import { pastEstimates, snowRecord } from "@/lib/japan-snow";
import { modelSnow } from "./fixtures/snow";
import { japanForecast, japanSnow, niseko } from "./japan-fixture";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("keeps measured zero, missing days, estimates and ski forecasts apart in JST", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-12T08:00:00+09:00"));
  vi.spyOn(api, "fetchHistory").mockResolvedValue([
    {
      resortId: "happo-one",
      source: "hakubavalley",
      cm: 0,
      asOf: "2026-01-10T23:15:00Z",
    },
    {
      resortId: "goryu",
      source: "hakubavalley",
      cm: 70,
      asOf: "2026-01-10T08:00:00+09:00",
    },
  ]);
  const part = {
    snowCm: 2,
    source: "Weathernews forecast",
    asOf: "2026-01-12T07:00:00+09:00",
  };
  const days = {
    days: [12, 13, 14].map((d) => ({
      date: `2026-01-${d}`,
      daytime: part,
      overnight: part,
    })),
  } as unknown as api.ResortSkiDays;
  const view = render(<SnowHistory snow={modelSnow()} days={days} />);
  const bars = () => [...view.container.querySelectorAll("[data-snow-bar]")];
  await waitFor(() => expect(bars()[4]).toHaveTextContent("08:15"));
  expect(bars().map((b) => b.getAttribute("data-cm"))).toEqual([
    null,
    null,
    null,
    null,
    "0",
    "45.6",
    "4",
    "4",
    "4",
  ]);
  expect(bars()[5]).toHaveAttribute("data-snow-bar", "estimate");
  fireEvent.click(screen.getByRole("button", { name: "Est." }));
  expect(screen.getByText(/previous 24 hours/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
  expect(screen.getByText(/overlaps today/)).toHaveTextContent("Weathernews");
  fireEvent.click(screen.getByRole("button", { name: "Reported" }));
  expect(screen.getByText(/Each resort reports/)).toBeVisible();
  view.rerender(
    <SnowHistory
      snow={modelSnow({
        newSnowSource: "Reported by the resort (hakubavalley.com)",
        newSnowCm: 9,
      })}
      days={null}
    />,
  );
  expect(bars()[5]).toHaveAttribute("data-snow-bar", "reported");
  expect(bars()[5]).toHaveTextContent("07:00");
  view.rerender(
    <SnowHistory
      snow={modelSnow({ newSnowAsOf: "2026-01-11T07:00:00+09:00" })}
      days={null}
    />,
  );
  expect(bars()[5]).toHaveTextContent("—");
});

it("outside the valley shows the model's past days as estimates, and asks nobody for reports", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T20:40:00+09:00"));
  const asked = vi.spyOn(api, "fetchHistory");
  const { container } = render(
    <SnowHistory
      snow={snowRecord(niseko, japanSnow, japanForecast)}
      days={japanForecast}
      estimates={pastEstimates(japanForecast)}
    />,
  );
  const bars = [...container.querySelectorAll("[data-snow-bar]")];
  expect(bars.map((b) => b.getAttribute("data-cm"))).toEqual([
    "4",
    "0",
    "22.4",
    "17.3",
    "18",
    "18",
    null,
  ]);
  expect(bars.slice(0, 4).map((b) => b.getAttribute("data-snow-bar"))).toEqual(
    Array(4).fill("estimate"),
  );
  expect(asked).not.toHaveBeenCalled();
  expect(container).not.toHaveTextContent(/hakubavalley/);
  fireEvent.click(screen.getByRole("button", { name: "Est." }));
  expect(screen.getByText(/midnight to midnight/)).toBeVisible();
});
