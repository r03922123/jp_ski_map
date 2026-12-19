"use client";

import { HERO, type Pose } from "@/lib/game/sprites";
import type { BusPhase } from "@/lib/nav/bus-journey";

export const DEFAULT_AVATAR_URL = "/monta-bear.webp";

/** Which pose the rider takes, from the trip's state (SPEC-game-theme "The hero"). */
export function heroPose(trip: {
  mode: "walk" | "bus";
  /** the navigator's phase; only "arrived" changes the pose */
  phase: string;
  bus?: BusPhase;
}): Pose {
  if (trip.mode === "bus" && trip.bus) {
    return { walk: "walk", wait: "idle", ride: "bus", arrived: "ride" }[
      trip.bus
    ] as Pose;
  }
  if (trip.phase === "arrived") return "ride";
  return "walk";
}

/**
 * The sprite faces the way it travels *on screen*: heading relative to the map's own
 * rotation. It is mirrored, never rotated (a heading-up map always reads "right").
 */
export function facesLeft(
  headingDeg: number | null,
  mapBearingDeg: number,
): boolean {
  if (headingDeg === null) return false;
  const rel = (((headingDeg - mapBearingDeg) % 360) + 360) % 360;
  return rel > 180 && rel < 360;
}

export function Hero({
  pose,
  left = false,
  alt,
  scale = 2,
}: {
  pose: Pose;
  left?: boolean;
  alt: string;
  scale?: number;
}) {
  const sprite = HERO[pose];

  return (
    // biome-ignore lint/performance/noImgElement: small bundled map marker
    <img
      src={DEFAULT_AVATAR_URL}
      alt={alt}
      width={sprite.w * scale}
      height={sprite.h * scale}
      data-pose={pose}
      style={{ transform: left ? "scaleX(-1)" : undefined }}
      className="object-contain [image-rendering:pixelated] drop-shadow-[0_2px_2px_rgb(34_34_58/0.4)]"
    />
  );
}
