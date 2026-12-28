import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BusLines } from "@/components/parchment/BusInk";
import { InkSki } from "@/components/parchment/InkLayers";
import type { InkLine } from "@/components/parchment/ink-data";
import type { SnowInk } from "@/components/parchment/snow-ink";

// SPEC-parchment-map: ink dark enough to read. The colours come from what the components draw.
const PAPERS = ["#f2e3c0", "#e8d5a8", "#eddcb4"]; // the gradient's two ends and the plain sheet
const READABLE = 3; // WCAG 1.4.11, for a drawing

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
const light = (c: number[]) => {
  const [r, g, b] = c.map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The least contrast of see-through ink on any of the papers. */
const contrast = (ink: string, opacity: number) =>
  Math.min(
    ...PAPERS.map((hex) => {
      const paper = rgb(hex);
      const seen = rgb(ink).map(
        (v, i) => v * opacity + paper[i] * (1 - opacity),
      );
      return (light(paper) + 0.05) / (light(seen) + 0.05);
    }),
  );

/** An element's stroke, with the opacity of everything it stands in. */
function inkOn(el: Element | null) {
  if (!el) throw new Error("not drawn");
  let opacity = 1;
  let stroke: string | null = null;
  for (let at: Element | null = el; at; at = at.parentElement) {
    opacity *= Number(at.getAttribute("opacity") ?? 1);
    stroke ??= at.getAttribute("stroke");
  }
  return contrast(stroke ?? "", opacity);
}

const V1 = {
  routeId: "v1",
  points: [
    { x: 0, y: 0 },
    { x: 9, y: 9 },
  ],
};
const drawLines = (chosen: typeof V1 | null) =>
  render(
    <svg aria-hidden="true">
      <BusLines routes={[V1]} chosen={chosen} stops={null} px={1} />
    </svg>,
  ).container;

const RUN = { id: "r", kind: "run", resort: "x", d: "M0 0L9 9" } as InkLine;
const LIFT = { ...RUN, id: "l", kind: "lift" } as InkLine;
function drawResort(ink: SnowInk) {
  const { container } = render(
    <svg aria-hidden="true">
      <InkSki
        ski={new Map([["x", [RUN, LIFT]]])}
        inkByResort={new Map([["x", ink]])}
        level="valley"
        px={1}
      />
    </svg>,
  );
  return container.querySelector("[data-ink-lift] path");
}

it("knows the paper the page is on", () => {
  const css = readFileSync("src/components/parchment/parchment.css", "utf8");
  expect(css).toMatch(/radial-gradient\([^;]*#f2e3c0 30%, #e8d5a8 100%\)/);
  expect(css).toMatch(/background-color: #eddcb4/);
});

it("can tell too pale an ink: the old ones", () => {
  expect(contrast("#9a5a43", 0.6)).toBeLessThan(READABLE);
  expect(contrast("#3b2a18", 0.5)).toBeLessThan(READABLE);
});

describe("shuttle lines", () => {
  it("can be read with none chosen", () => {
    const line = drawLines(null).querySelector("[data-parchment-line]");
    expect(inkOn(line)).toBeGreaterThanOrEqual(READABLE);
  });

  it("step back for a chosen one", () => {
    const page = drawLines(V1);
    const bold = page.querySelector("[data-chosen-line] path:nth-of-type(2)");
    const other = page.querySelector("[data-parchment-line]");
    expect(inkOn(bold)).toBeGreaterThan(2.5 * inkOn(other));
  });
});

describe("a resort with no report", () => {
  it("can be read, and is still broken and paler than one with little snow", () => {
    const ghost = drawResort({ reported: false });
    const little = drawResort({ reported: true, tone: 0 });
    expect(inkOn(ghost)).toBeGreaterThanOrEqual(READABLE);
    expect(inkOn(little)).toBeGreaterThan(1.3 * inkOn(ghost));
    expect(ghost).toHaveAttribute("stroke-dasharray");
    expect(little).not.toHaveAttribute("stroke-dasharray");
  });
});
