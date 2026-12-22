import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Hero } from "@/components/HeroMarker";
import { emptyRider, parseRider } from "@/lib/game/rider";

it("retains progress but ignores any saved selfie and displays the bundled bear", () => {
  const rider = { ...emptyRider(), name: "Sora" };
  expect(
    parseRider({ ...rider, avatarDataUrl: "data:image/webp;base64,AAAA" }),
  ).toEqual(rider);
  render(<Hero pose="idle" alt="Rider avatar" />);
  expect(screen.getByRole("img")).toHaveAttribute("src", "/monta-bear.webp");
});
