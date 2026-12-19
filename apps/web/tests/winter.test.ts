import { expect, it } from "vitest";
import { elapsedSeconds } from "@/lib/bus-sort";

it("counts waiting and walking at both ends in Japan time", () => {
  const end = { arrivesAt: "2027-01-12T12:06:00+09:00", doorArrivesAt: null };
  expect(elapsedSeconds(end, "2027-01-12T11:25")).toBe(41 * 60);
  expect(
    elapsedSeconds(
      { ...end, doorArrivesAt: "2027-01-12T12:11:00+09:00" },
      "2027-01-12T11:25",
    ),
  ).toBe(46 * 60);
  expect(
    elapsedSeconds({ ...end, arrivesAt: null }, "2027-01-12T11:25"),
  ).toBeNull();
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
  expect(afterVisit("2026-12-31T23:20", 601, 30)).toBe("2027-01-01T00:01");
});
