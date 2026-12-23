import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SkiLine } from "@/components/map/SkiLinesLayer";
import { SkiLinePicker } from "@/components/SkiLinePicker";

const lift: SkiLine = {
  id: "l1",
  kind: "lift",
  name: "国際第１ペア, Kokusai 1",
  difficulty: null,
  liftType: "chair_lift",
  resortId: "happo-one",
  distanceM: 1320,
  minElevationM: 800,
  maxElevationM: 1190,
  slopePct: 32,
  durationS: null,
};
const run: SkiLine = {
  ...lift,
  id: "r1",
  kind: "run",
  name: null,
  difficulty: "advanced",
  liftType: null,
  distanceM: 598,
};

it("names each line under the finger, and picks the one pressed", () => {
  const onPick = vi.fn();
  render(
    <SkiLinePicker lines={[lift, run]} onPick={onPick} onClose={() => {}} />,
  );
  const [first, second] = screen
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-label") !== "Close");
  expect(first).toHaveTextContent("国際第１ペア");
  expect(first).toHaveTextContent("Chair lift · 1.32 km");
  expect(second).toHaveTextContent("Advanced run");
  expect(second).toHaveTextContent("598 m");
  fireEvent.click(first);
  expect(onPick).toHaveBeenCalledWith(lift);
});
