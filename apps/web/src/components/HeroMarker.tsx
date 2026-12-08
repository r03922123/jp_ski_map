"use client";

import { useState } from "react";
import { useRider } from "@/lib/game/rider";
import { HERO, type Pose } from "@/lib/game/sprites";
import type { BusPhase } from "@/lib/nav/bus-journey";

export const DEFAULT_AVATAR_URL = "/default-avatar.webp";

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
  avatarDataUrl,
}: {
  pose: Pose;
  left?: boolean;
  alt: string;
  scale?: number;
  avatarDataUrl?: string;
}) {
  const rider = useRider();
  const customAvatar = avatarDataUrl ?? rider.avatarDataUrl;
  const [erroredUrl, setErroredUrl] = useState<string | null>(null);
  const sprite = HERO[pose];
  const useCustom = Boolean(customAvatar && erroredUrl !== customAvatar);

  return (
    // biome-ignore lint/performance/noImgElement: static 8-bit avatar or local data URL badge
    <img
      src={useCustom ? customAvatar : DEFAULT_AVATAR_URL}
      alt={alt}
      width={sprite.w * scale}
      height={sprite.h * scale}
      data-pose={pose}
      data-custom-avatar={useCustom ? "true" : undefined}
      onError={
        useCustom && customAvatar
          ? () => setErroredUrl(customAvatar)
          : undefined
      }
      style={{ transform: left ? "scaleX(-1)" : undefined }}
      className="object-contain [image-rendering:pixelated] drop-shadow-[0_2px_2px_rgb(34_34_58/0.4)]"
    />
  );
}
