import { describe, expect, it } from "vitest";
import { linesUnder } from "@/lib/pick-line";

// one pixel a degree, so a line's coordinates are where it is drawn
const project = ([x, y]: [number, number]) => ({ x, y });
const line = (id: string, coordinates: [number, number][], kind = "run") => ({
  properties: { id, kind, resortId: "happo-one" },
  geometry: { type: "LineString", coordinates },
});
const across = (id: string, y: number) =>
  line(id, [
    [0, y],
    [100, y],
  ]);
const ids = (features: object[], y: number, tie: number) =>
  linesUnder(features as never, { x: 50, y }, project, tie).map((l) => l.id);

describe("linesUnder", () => {
  it("takes the nearest line, not the one drawn on top", () => {
    expect(ids([across("top", 8), across("lift", 1)], 0, 3)).toEqual(["lift"]);
  });

  it("names every line too close to tell apart, nearest first", () => {
    expect(
      ids([across("b", 4), across("a", 0), across("far", 9)], 0, 6),
    ).toEqual(["a", "b"]);
  });

  it("counts a line cut into tiles once, by its nearest piece", () => {
    expect(ids([across("a", 7), across("b", 3), across("a", 1)], 0, 6)).toEqual(
      ["a", "b"],
    );
  });

  it("measures an area by its outline", () => {
    const area = {
      ...across("area", 0),
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 2],
            [100, 2],
            [100, 40],
            [0, 2],
          ],
        ],
      },
    };
    expect(ids([across("run", 6), area], 0, 1)).toEqual(["area"]);
  });

  it("lists no more than fit a phone's card", () => {
    const many = Array.from({ length: 9 }, (_, i) => across(`r${i}`, i / 10));
    expect(ids(many, 0, 6)).toHaveLength(5);
  });

  it("ignores what is no run or lift", () => {
    expect(
      ids([{ ...across("x", 0), properties: { kind: "road" } }], 0, 6),
    ).toEqual([]);
  });
});
