"use client";

import { useEffect, useState } from "react";
import { PixelSprite } from "@/components/PixelSprite";
import { useRider } from "@/lib/game/rider";
import { HERO, type Pose } from "@/lib/game/sprites";
import type { BusPhase } from "@/lib/nav/bus-journey";

const FPS = 6; // SPEC-game-theme: 4–8 fps

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The current frame of an `n`-frame loop; frame 0 forever with reduced motion. */
function useFrame(n: number): number {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    setFrame(0);
    if (n < 2 || prefersReducedMotion()) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % n), 1000 / FPS);
    return () => clearInterval(id);
  }, [n]);
  return frame;
}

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
  const frame = useFrame(sprite.frames.length) % sprite.frames.length;

  if (customAvatar && erroredUrl !== customAvatar) {
    return (
      // biome-ignore lint/performance/noImgElement: local data URL avatar badge
      <img
        src={customAvatar}
        alt={alt}
        width={sprite.w * scale}
        height={sprite.h * scale}
        data-custom-avatar="true"
        onError={() => setErroredUrl(customAvatar)}
        style={{ transform: left ? "scaleX(-1)" : undefined }}
        className="object-contain drop-shadow-[0_2px_2px_rgb(34_34_58/0.4)]"
      />
    );
  }

  return (
    <PixelSprite
      id={`hero-${pose}`}
      sprite={sprite}
      frame={frame}
      mirrored={left}
      scale={scale}
      alt={alt}
      className="drop-shadow-[0_2px_0_rgb(34_34_58/0.35)]"
      data={{ "data-pose": pose, "data-frame": frame }}
    />
  );
}
