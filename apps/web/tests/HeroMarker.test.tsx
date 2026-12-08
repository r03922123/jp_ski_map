import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_AVATAR_URL,
  facesLeft,
  Hero,
  heroPose,
} from "@/components/HeroMarker";
import { MARKER_PX } from "@/lib/route-geo";

describe("Hero (SPEC-hero-avatar)", () => {
  // the map's fit padding reserves MARKER_PX above the start point (route-geo.ts); a
  // bigger sprite (1.5x to 2x, dcf0bb1) slid under the landscape trip card unnoticed
  it("is as tall as the room the map's fit reserves for it", () => {
    render(<Hero pose="idle" alt="Starting point" />);
    const img = screen.getByRole("img", { name: "Starting point" });
    expect(Number(img.getAttribute("height"))).toBe(MARKER_PX);
  });

  it("renders the static 8-bit bear as default avatar and flips when facing left", () => {
    render(<Hero pose="walk" left alt="Your position" />);
    const img = screen.getByRole("img", { name: "Your position" });
    expect(img).toHaveAttribute("src", DEFAULT_AVATAR_URL);
    expect(img).toHaveAttribute("data-pose", "walk");
    expect(img).not.toHaveAttribute("data-custom-avatar");
    expect(img).toHaveStyle({ transform: "scaleX(-1)" });
  });

  it("renders custom avatar badge when avatarDataUrl is set and falls back to default on error", () => {
    const dataUrl = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4";
    render(
      <Hero pose="walk" left alt="Your position" avatarDataUrl={dataUrl} />,
    );
    const img = screen.getByRole("img", { name: "Your position" });
    expect(img).toHaveAttribute("src", dataUrl);
    expect(img).toHaveAttribute("data-custom-avatar", "true");
    expect(Number(img.getAttribute("height"))).toBe(MARKER_PX);
    expect(img).toHaveStyle({ transform: "scaleX(-1)" });

    fireEvent.error(img);
    expect(img).toHaveAttribute("src", DEFAULT_AVATAR_URL);
    expect(img).not.toHaveAttribute("data-custom-avatar");
  });
});

describe("heroPose", () => {
  it("follows the trip", () => {
    expect(heroPose({ mode: "walk", phase: "following" })).toBe("walk");
    expect(heroPose({ mode: "walk", phase: "arrived" })).toBe("ride");
    expect(heroPose({ mode: "bus", phase: "following", bus: "walk" })).toBe(
      "walk",
    );
    expect(heroPose({ mode: "bus", phase: "following", bus: "wait" })).toBe(
      "idle",
    );
    expect(heroPose({ mode: "bus", phase: "following", bus: "ride" })).toBe(
      "bus",
    );
    expect(heroPose({ mode: "bus", phase: "arrived", bus: "arrived" })).toBe(
      "ride",
    );
  });
});

describe("facesLeft: travel direction on screen, never a rotation", () => {
  it("faces right when the map turns with you (heading up)", () => {
    expect(facesLeft(250, 250)).toBe(false);
  });
  it("on a north-up map, west-bound faces left, east-bound right", () => {
    expect(facesLeft(270, 0)).toBe(true);
    expect(facesLeft(90, 0)).toBe(false);
    expect(facesLeft(null, 0)).toBe(false);
  });
});
