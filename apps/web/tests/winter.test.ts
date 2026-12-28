import { expect, it } from "vitest";
import { elapsedSeconds, tightMinutes } from "@/lib/bus-sort";

it("counts a trip from leaving for the bus, with the walk at both ends", () => {
  const trip = {
    departsAt: "2027-01-12T11:35:00+09:00",
    walkS: 10 * 60,
    arrivesAt: "2027-01-12T12:06:00+09:00",
    doorArrivesAt: null,
  };
  expect(elapsedSeconds(trip)).toBe(41 * 60);
  expect(
    elapsedSeconds({ ...trip, doorArrivesAt: "2027-01-12T12:11:00+09:00" }),
  ).toBe(46 * 60);
  expect(elapsedSeconds({ ...trip, arrivesAt: null })).toBeNull();
});

it("warns only of a walk that leaves less than three minutes", () => {
  const bus = { timed: true, walkS: 660, waitS: 60 };
  expect(tightMinutes(bus)).toBe(1);
  expect(tightMinutes({ ...bus, waitS: 180 })).toBeNull();
  expect(tightMinutes({ ...bus, walkS: 0, waitS: 0 })).toBeNull(); // already there
  expect(tightMinutes({ ...bus, timed: false })).toBeNull();
});

import { findGuide, meetingUrl, readMeeting } from "@/lib/village";

it("routes category searches to businesses, not resorts", () => {
  expect(findGuide("snowboard rental")?.length).toBe(2);
  expect(findGuide("supermarket")?.[0].name).toContain("Delicia");
  expect(findGuide("Hotel Hakuba")).toBeNull();
  expect(findGuide("Happo")).toBeNull();
});
it("shares only a public id and JST time", () => {
  const link = meetingUrl(
    "https://example.org/?from=private&stops=hotel#secret",
    "rhythm",
    "2027-01-12T09:00",
  );
  expect(link).toBe("https://example.org/?meet=rhythm&at=2027-01-12T09%3A00");
  expect(readMeeting(new URL(link).search)?.id).toBe("rhythm");
  expect(readMeeting("?meet=hotel&at=bad")).toBeNull();
});

import { afterVisit } from "@/lib/village";

it("computes the onward departure after a walk and fitting, across midnight", () => {
  expect(afterVisit(new Date("2026-12-31T23:20:00+09:00"), 601, 30)).toBe(
    "2027-01-01T00:01",
  );
});
it("keeps the seconds of the start, and rounds up only at the end", () => {
  const leave = (time: string, walkS: number) =>
    afterVisit(new Date(`2027-01-12T${time}+09:00`), walkS, 0);
  expect(leave("10:00:59", 300)).toBe("2027-01-12T10:06");
  expect(leave("10:00:00", 300)).toBe("2027-01-12T10:05");
  expect(leave("10:00:30", 270)).toBe("2027-01-12T10:05");
});
