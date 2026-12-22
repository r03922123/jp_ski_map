"use client";

import { useQuery } from "@tanstack/react-query";
import { PixelSprite } from "@/components/PixelSprite";
import { resortsQuery } from "@/lib/api";
import { useRider } from "@/lib/game/rider";
import { worldBadge } from "@/lib/game/sprites";
import { worldNumbers } from "@/lib/game/worlds";
import { useI18n } from "@/lib/i18n";

/** The resort's world in the game, and whether its stamp is earned. */
export function StampStatus({ resortId }: { resortId: string }) {
  const { t } = useI18n();
  const catalog = useQuery(resortsQuery);
  const rider = useRider();
  const world = worldNumbers(catalog.data ?? []).get(resortId);
  if (world === undefined) return null;
  return (
    <p
      data-world={world}
      className="m-0 flex items-center gap-1.5 text-sm text-mute"
    >
      <PixelSprite
        id={`world-${world}`}
        sprite={worldBadge(world)}
        scale={1}
        alt=""
      />
      {t.worldN(world)} · {rider.stamps[resortId] ? t.stamped : t.notStamped}
    </p>
  );
}
