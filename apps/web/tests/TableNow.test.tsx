import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TableNow } from "@/components/TableNow";
import type { ResortWeather } from "@/lib/api";
import type { ResortSnow } from "@/lib/snow-contract";

const AT = "2026-12-23T10:00:00+09:00";
const NOW = new Date("2026-12-23T10:24:00+09:00");
const weather = [
  { resortId: "a", weatherCode: 200, windSpeedMs: 3, windDirDeg: 250 },
  { resortId: "b", weatherCode: 200, windSpeedMs: 0, windDirDeg: 250 },
] as ResortWeather[];
const snow = [
  {
    resortId: "a",
    newSnowCm: 4,
    newSnowAsOf: AT,
    temperatureC: -6,
    temperatureAsOf: AT,
    lifts: { open: 8, total: 19, asOf: AT },
  },
  { resortId: "b", newSnowCm: null, temperatureC: -2, lifts: null },
] as unknown as ResortSnow[];

function line(over: Partial<Parameters<typeof TableNow>[0]> = {}) {
  const onShow = vi.fn();
  render(
    <TableNow
      now={NOW}
      sun={{ azimuthDeg: 160, altitudeDeg: 27.2 }}
      weather={weather}
      weatherAt={AT}
      snow={snow}
      onShow={onShow}
      {...over}
    />,
  );
  return onShow;
}
const cell = (id: string) =>
  document.querySelector(`[data-now=${id}]`) as HTMLElement;

describe("the valley's line on the table (SPEC-hakuba-table T7)", () => {
  it("has Hakuba's clock, the sky and the sun", () => {
    line();
    const region = screen.getByRole("region", { name: "The valley now" });
    expect(region).toHaveTextContent("10:24");
    expect(region).toHaveTextContent("cloudy");
    expect(region).toHaveTextContent("Sun 27° up");
  });

  it("says each number in words, and opens its projection", () => {
    const onShow = line();
    expect(cell("air")).toHaveAccessibleName(
      "Summit temperatures −6…−2 °, Wind 0…3 m/s",
    );
    expect(cell("lifts")).toHaveAccessibleName("Lifts running now 8 / 19");
    for (const id of ["air", "lifts", "snow"]) fireEvent.click(cell(id));
    expect(onShow.mock.calls.flat()).toEqual(["air", "lifts", "snow"]);
  });

  it("dims what is over 90 minutes old, and names no sky from it", () => {
    line({ weatherAt: "2026-12-23T08:00:00+09:00" });
    expect(cell("air")).toHaveAttribute("data-stale");
    expect(cell("lifts")).not.toHaveAttribute("data-stale");
    expect(screen.getByRole("region")).not.toHaveTextContent("cloudy");
    expect(cell("air").querySelector(".lucide-thermometer")).not.toBeNull();
  });

  it("shows a dash, never a zero, for what nobody reported", () => {
    line({ weather: [], weatherAt: null, snow: [], sun: null });
    for (const id of ["air", "lifts", "snow"]) {
      expect(cell(id)).toHaveTextContent("—");
      expect(cell(id)).not.toHaveTextContent("0");
    }
    expect(document.querySelector("[data-now-sun]")).toBeNull();
  });

  it("shows that its numbers are on their way", () => {
    line({ snow: [], weather: [], snowWaiting: true, weatherWaiting: true });
    for (const id of ["air", "lifts", "snow"]) {
      expect(cell(id).querySelector("[data-waiting-value]")).not.toBeNull();
      expect(cell(id)).not.toHaveTextContent("—");
      expect(cell(id)).toHaveAccessibleName(/Loading…/);
    }
  });

  it("on another resort's table says how much is open, for nobody counts its lifts", () => {
    const onShow = line({
      runsOpen: { status: "mostly_open", at: AT },
      snow: snow.slice(1),
    });
    expect(
      screen.getByRole("region", { name: "This resort now" }),
    ).toBeVisible();
    expect(cell("lifts")).toHaveAccessibleName(/Runs open now Most/);
    fireEvent.click(cell("lifts"));
    expect(onShow).toHaveBeenCalledWith("lifts");
  });

  it("says nothing of runs nobody reports on", () => {
    line({ runsOpen: { status: null, at: null } });
    expect(cell("lifts")).toHaveAccessibleName(/Runs open now —/);
  });
});
