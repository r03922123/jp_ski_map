import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BusPanel, type BusPanelProps } from "@/components/BusPanel";
import type {
  BusOption,
  BusResult,
  ChangeTrip,
  JourneyResult,
  PlaceBusResult,
  Resort,
} from "@/lib/api";
import { changeTrips } from "@/lib/change-trips";
import fixture from "../e2e/fixtures/bus-options-2026-03-20.json";
import placeFixture from "../e2e/fixtures/bus-to-place-2026-03-20.json";

const at = (time: string) => `2026-03-20T${time}:00+09:00`;
const walk = (durationS: number | null, slowS = 0) => ({
  kind: "walk-estimate" as const,
  fastS: 0,
  slowS,
  durationS,
  distanceM: null,
  source: "flat" as const,
});
const stop = (id: string) => ({
  id: `stop-${id.toLowerCase()}`,
  name: id,
  coord: null,
});
type Leg = [
  route: string,
  from: string,
  departs: string,
  to: string,
  arrives: string,
];

/** A trip as /api/bus/journeys gives it; the parts the panel doesn't read are left out. */
const tripOf = (legs: Leg[], walkToPlaceS = 0, betweenSlowS = 0) =>
  ({
    rides: legs.map(([routeId, from, departs, to, arrives], i) => ({
      routeId,
      sourceUrl: null,
      adultJpy: 1000,
      freeWithPass: true,
      walk: i === 0 ? walk(120) : walk(null, betweenSlowS),
      board: stop(from),
      departs: { kind: "scheduled", at: at(departs), source: "timetable" },
      alight: stop(to),
      arrives: { kind: "scheduled", at: at(arrives), source: "timetable" },
    })),
    walkToPlace: walk(walkToPlaceS, 9999),
    changes: legs.length - 1,
    manyChanges: false,
  }) as unknown as ChangeTrip;

const answer = (...journeys: ChangeTrip[]): JourneyResult => ({
  status: "ok",
  nextServiceDate: null,
  walk: null,
  journeys,
});
const viaHappo = tripOf([
  ["v2", "Cortina", "10:10", "Happo", "10:50"],
  ["v1", "Happo", "11:20", "Jigatake", "12:28"],
]);
const resorts = [
  { id: "jigatake", name: { en: "Jigatake Snow Resort", ja: "" } },
] as unknown as Resort[];

function renderPanel(overrides: Partial<BusPanelProps> = {}) {
  const onDepartAtChange = vi.fn();
  render(
    <BusPanel
      resorts={resorts}
      result={{ status: "success", data: fixture as BusResult }}
      onlyResortId="jigatake"
      night={{ status: "idle" }}
      showNight={false}
      onShowNightChange={vi.fn()}
      freeOnly={false}
      onFreeOnlyChange={vi.fn()}
      departAt="2026-03-20T08:00"
      onDepartAtChange={onDepartAtChange}
      selected={null}
      onSelect={vi.fn()}
      {...overrides}
    />,
  );
}
const list = () =>
  screen.queryByRole("region", { name: "With a change of bus" });

describe("changeTrips", () => {
  const direct = (doorArrivesAt: string) =>
    [{ arrivesAt: null, doorArrivesAt }] as unknown as BusOption[];

  it("keeps every trip with a change when no direct bus goes", () => {
    expect(changeTrips(answer(viaHappo), [])).toEqual([viaHappo]);
  });

  it("leaves out direct journeys: the list above has them", () => {
    const ride = tripOf([["v1", "Happo", "08:00", "Jigatake", "08:41"]]);
    expect(changeTrips(answer(ride), [])).toEqual([]);
  });

  it("beside a direct bus, keeps only trips that arrive before it", () => {
    expect(changeTrips(answer(viaHappo), direct(at("12:28")))).toEqual([]);
    expect(changeTrips(answer(viaHappo), direct(at("12:29")))).toHaveLength(1);
  });

  it("counts the walk from the last stop", () => {
    const walked = tripOf(
      [
        ["v2", "Cortina", "10:10", "Happo", "10:50"],
        ["v1", "Happo", "11:20", "Jigatake", "12:28"],
      ],
      120,
    );
    expect(changeTrips(answer(walked), direct(at("12:30")))).toEqual([]);
  });
});

describe("BusPanel trips with a change", () => {
  it("shows them where no direct bus goes, instead of saying there is none", () => {
    renderPanel({ journeys: { status: "success", data: answer(viaHappo) } });

    expect(
      screen.getByText("No direct shuttle to this resort after this time."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No more shuttles/)).toBeNull();
    const trips = within(list()!);
    const row = trips.getByRole("button", { expanded: true });
    expect(row).toHaveTextContent("V2›V1");
    expect(trips.getByText("Leave by").parentElement).toHaveTextContent(
      "10:08",
    );
    expect(row).toHaveTextContent("1 change");
    expect(row).toHaveTextContent("10:10 → 12:28");
    expect(row).toHaveTextContent("2 h 20 min total"); // from the 2 min walk to the 10:10
    const legs = trips.getByRole("list", { name: "Journey" });
    expect(legs.querySelectorAll("[data-bus-fare]")).toHaveLength(2);
    expect(legs).toHaveTextContent("Adult ¥1,000");
    expect(legs).toHaveTextContent("Tap payments cover one ride only");
    expect(legs).not.toHaveTextContent("¥2,000");
    expect(legs).toHaveTextContent("Walk 2 min to Cortina");
    expect(legs).toHaveTextContent("Line V2 · 10:10 Cortina → 10:50 Happo");
    expect(legs).toHaveTextContent("Change at Happo: 30 min");
    expect(legs).toHaveTextContent("Line V1 · 11:20 Happo → 12:28 Jigatake");

    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(trips.queryByRole("list", { name: "Journey" })).toBeNull();
  });

  it("includes the date when the walk starts the previous evening in Hakuba", () => {
    const night = structuredClone(viaHappo);
    night.rides[0].departs.at = at("00:01");
    renderPanel({ journeys: { status: "success", data: answer(night) } });
    expect(screen.getByText("Leave by").parentElement).toHaveTextContent(
      /Mar 19.*23:59/,
    );
  });

  it("does not invent a walk when the time to the first stop is unknown", () => {
    const unknown = structuredClone(viaHappo);
    unknown.rides[0].walk.durationS = null;
    renderPanel({ journeys: { status: "success", data: answer(unknown) } });
    expect(screen.queryByText("Leave by")).toBeNull();
  });

  it("says how much of a change is on foot, at the slow end", () => {
    const onFoot = tripOf(
      [
        ["v2", "Cortina", "08:10", "Echoland", "09:12"],
        ["r1", "Misorano", "09:55", "Jigatake", "10:40"],
      ],
      0,
      768,
    );
    renderPanel({ journeys: { status: "success", data: answer(onFoot) } });

    expect(list()).toHaveTextContent(
      "Change: 43 min, with up to 13 min on foot to Misorano",
    );
  });

  it("marks a time from the road estimate, and says what the mark means", () => {
    const estimated = structuredClone(viaHappo);
    estimated.rides[0].arrives.source = "road-estimate";
    renderPanel({ journeys: { status: "success", data: answer(estimated) } });

    expect(list()).toHaveTextContent("10:10 Cortina → ≈10:50 Happo");
    expect(list()).toHaveTextContent(/estimate/i);
  });

  it("says there is no bus only once the trips with a change are known", () => {
    const none = "No more shuttles to this resort after this time.";
    renderPanel({ journeys: { status: "loading" } });
    expect(screen.queryByText(none)).toBeNull();
    expect(screen.getByText(/Looking for trips/)).toBeInTheDocument();
  });

  it("says so when there is neither, and offers tomorrow", () => {
    renderPanel({ journeys: { status: "success", data: answer() } });
    expect(
      screen.getByText("No more shuttles to this resort after this time."),
    ).toBeInTheDocument();
    expect(list()).toBeNull();
  });

  it("doesn't claim there is no bus when the check failed", () => {
    renderPanel({ journeys: { status: "error" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't check trips with a change.",
    );
    expect(screen.queryByText(/No more shuttles/)).toBeNull();
  });

  it("shows them to a place too", () => {
    renderPanel({
      onlyResortId: undefined,
      place: {
        name: "JR Hakuba Station",
        result: {
          status: "success",
          data: { ...(placeFixture as PlaceBusResult), options: [] },
        },
        onClear: vi.fn(),
      },
      journeys: { status: "success", data: answer(viaHappo) },
    });
    expect(list()).toHaveTextContent("10:10 → 12:28");
  });
});
