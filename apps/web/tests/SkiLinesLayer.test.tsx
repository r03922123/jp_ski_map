import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { LODGING_LAYER } from "@/components/map/LodgingLayer";
import {
  JAPAN_SKI_HIT_LAYER,
  LIFT_COLOR,
  runColor,
  SKI_HIT_LAYER,
  SKI_LAYERS,
  SkiLinesLayer,
  skiLineOf,
} from "@/components/map/SkiLinesLayer";

vi.mock("react-map-gl/maplibre", () => ({
  Source: (p: { children?: ReactNode }) => <div>{p.children}</div>,
  Layer: ({ id, ...rest }: { id: string }) => (
    <i data-layer={id} data-style={JSON.stringify(rest)} />
  ),
}));

const GREEN = "#1c8540";
const RED = "#cd2626";
const ORANGE = "hsl(34,100%,50%)";

// the tap boundary: MapLibre hands over untyped properties
describe("skiLineOf", () => {
  it("keeps the measured numbers and nulls what isn't a number", () => {
    expect(
      skiLineOf({
        id: "a",
        kind: "lift",
        name: "Adam",
        liftType: "gondola",
        resortId: "happo-one",
        distanceM: 2044,
        minElevationM: 768,
        maxElevationM: 1391,
        slopePct: 32.3,
        durationS: "480",
      }),
    ).toMatchObject({
      distanceM: 2044,
      minElevationM: 768,
      maxElevationM: 1391,
      slopePct: 32.3,
      durationS: null,
      difficulty: null,
    });
    expect(skiLineOf({ kind: "road" })).toBeNull();
  });
});

describe("run colours (SPEC-ski-runs, Japan convention)", () => {
  it.each([
    ["novice", GREEN],
    ["easy", GREEN],
    ["intermediate", RED],
    ["advanced", "#141418"],
    ["expert", "#141418"],
    ["freeride", ORANGE],
    ["extreme", ORANGE],
    [null, "hsl(0,0%,35%)"],
  ])("%s is %s", (difficulty, colour) => {
    expect(runColor(difficulty)).toBe(colour);
  });

  it("the run layer draws from the same table, grey when unknown", () => {
    const { container } = render(<SkiLinesLayer />);
    const style = (id: string) =>
      JSON.parse(
        container
          .querySelector(`[data-layer="${id}"]`)
          ?.getAttribute("data-style") ?? "{}",
      );
    const match = style("ski-runs").paint["line-color"];
    expect(match.slice(0, 2)).toEqual(["match", ["get", "difficulty"]]);
    expect(match.at(-1)).toBe(runColor(null));
    for (let i = 2; i < match.length - 1; i += 2)
      expect(match[i + 1]).toBe(runColor(match[i]));
    expect(style("ski-lifts").paint["line-color"]).toBe(LIFT_COLOR);
  });

  it("every layer sits under the lodging pins, lines from zoom 10, names from 14", () => {
    const { container } = render(<SkiLinesLayer />);
    const layers = [...container.querySelectorAll("[data-layer]")].map(
      (el) => ({
        id: el.getAttribute("data-layer"),
        ...JSON.parse(el.getAttribute("data-style") ?? "{}"),
      }),
    );
    expect(layers.map((l) => l.id)).toEqual(SKI_LAYERS);
    for (const l of layers) expect(l.beforeId).toBe(LODGING_LAYER);
    expect(layers.map((l) => l.minzoom)).toEqual([10, 10, 10, 10, 10, 14, 10]);
  });

  // the card's line stands out, as Google outlines a selected place
  it("outlines only the selected line, and a finger-wide invisible target takes taps", () => {
    const { container } = render(<SkiLinesLayer selectedId="r1" />);
    const style = (id: string) =>
      JSON.parse(
        container
          .querySelector(`[data-layer="${id}"]`)
          ?.getAttribute("data-style") ?? "{}",
      );
    expect(style("ski-selected").filter).toEqual(["==", ["get", "id"], "r1"]);
    expect(style(SKI_HIT_LAYER).paint["line-opacity"]).toBe(0);
    expect(style(SKI_HIT_LAYER).paint["line-width"]).toBeGreaterThanOrEqual(16);
  });

  it("close up on the table the picked line is bright, its resort's others and the rest step back", () => {
    const { container } = render(
      <SkiLinesLayer regionId="happo-one" selectedId="r1" />,
    );
    for (const id of ["ski-runs", "ski-lifts"]) {
      const { paint } = JSON.parse(
        container
          .querySelector(`[data-layer="${id}"]`)
          ?.getAttribute("data-style") ?? "{}",
      );
      const [, picked, bright, , own, rest] = paint["line-opacity"];
      expect(picked).toEqual(["==", ["get", "id"], "r1"]);
      expect(bright).toBe(1);
      expect(own).toBeLessThan(0.6);
      expect(rest).toBeLessThan(own);
    }
  });
});

it("outside the valley the same layers have names of their own", () => {
  const { container } = render(<SkiLinesLayer japan={[]} />);
  const ids = [...container.querySelectorAll("[data-layer]")].map((el) =>
    el.getAttribute("data-layer"),
  );
  expect(ids).toEqual(SKI_LAYERS.map((id) => `japan-${id}`));
  expect(ids).toContain(JAPAN_SKI_HIT_LAYER);
});
