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
