import { describe, expect, it } from "vitest";
import { busStopOf, lineColors } from "@/components/map/BusLinesLayer";

describe("bus layer helpers (SPEC-bus-schedules v1.5)", () => {
  it("reads a tapped stop with its point", () => {
    expect(
      busStopOf({
        properties: { stopId: "happo", name: "Happo", nameJa: "八方" },
        geometry: { type: "Point", coordinates: [137.85, 36.7] },
      }),
    ).toEqual({
      stopId: "happo",
      name: "Happo",
      nameJa: "八方",
      coord: { lat: 36.7, lng: 137.85 },
    });
  });

  it("is not a stop without an id or a point", () => {
    expect(
      busStopOf({
        properties: { name: "x" },
        geometry: { type: "Point", coordinates: [0, 0] },
      }),
    ).toBeNull();
    expect(
      busStopOf({
        properties: { stopId: "a", name: "x" },
        geometry: { type: "LineString" },
      }),
    ).toBeNull();
  });

  it("maps each route to its line colour, ignoring stops", () => {
    expect(
      lineColors({
        features: [
          {
            geometry: { type: "LineString" },
            properties: { routeId: "line-f", color: "#E91E63" },
          },
          { geometry: { type: "Point" }, properties: {} },
        ],
      }),
    ).toEqual({ "line-f": "#E91E63" });
  });
});
