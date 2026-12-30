"use client";

import { CircleDot, CornerUpRight, Plus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { MapCard } from "@/components/MapCard";
import type { Coord, Resort } from "@/lib/api";
import { formatDistance } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import { distanceM } from "@/lib/route-geo";

// T2: one prominent action (Go here, Google's Directions; Start here in Bus), the rest
// outlined. Google's pills: an icon and a word, in one row that scrolls sideways
const PILL =
  "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium";
const PRIMARY = `${PILL} bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`;
const SECONDARY = `${PILL} border bg-background text-primary hover:bg-muted`;
const ICON = "size-4";

/**
 * The card on a dropped pin (docs/ux/behaviour-cards.md BC-A1). In Google Maps a long-press
 * drops a pin and only a button on its card edits the trip. Ours offers what a ski trip
 * needs: Start here (where am I staying), Go here, Add stop. An action is shown only when
 * it applies (no `onGo` in Bus, no `onAddStop` without a destination).
 */
export function PinCard({
  name,
  coord,
  origin,
  resorts = [],
  onStart,
  onGo,
  onAddStop,
  onClose,
  save,
  mapsLinks,
}: {
  name: string | null;
  coord: Coord;
  origin?: Coord | null;
  resorts?: Resort[];
  onStart: () => void;
  onGo?: () => void;
  onAddStop?: () => void;
  onClose: () => void;
  /** the place's Save (☆) button, beside the actions */
  save?: ReactNode;
  /** a hotel in Google Maps, under the actions */
  mapsLinks?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const ja = locale === "ja";
  const { lat, lng } = coord;
  const [reading, setReading] = useState<{
    lat: number;
    lng: number;
    m: number | null;
  } | null>(null);
  useEffect(() => {
    if (typeof createImageBitmap === "undefined") return;
    const controller = new AbortController();
    import("@/lib/table-light/heights")
      .then(({ pinHeight }) => pinHeight(lng, lat, controller.signal))
      .catch(() => null)
      .then((m) => {
        if (!controller.signal.aborted) setReading({ lat, lng, m });
      });
    return () => controller.abort();
  }, [lat, lng]);
  const height = reading?.lat === lat && reading.lng === lng ? reading.m : null;
  const distance = (point: Coord) =>
    distanceM([lng, lat], [point.lng, point.lat]);
  const reference = origin
    ? { name: ja ? "出発地" : "start", m: distance(origin) }
    : resorts
        .flatMap((r) =>
          r.accessPoints.map((p) => ({
            name: shortResortName(r.name, locale),
            m: distance(p.coord),
          })),
        )
        .sort((a, b) => a.m - b.m)[0];
  return (
    <MapCard
      title={name ?? t.droppedPin}
      subtitle={`${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)}`}
      onClose={onClose}
    >
      <div
        data-pin-details
        className="text-xs text-muted-foreground tabular-nums"
      >
        <div>
          {ja ? "標高" : "Elevation"} {height == null ? "—" : `≈ ${height} m`} ·
          Copernicus GLO-30
        </div>
        {reference && (
          <div>
            {ja
              ? `${reference.name}からの直線距離`
              : `Straight line from ${reference.name}`}{" "}
            · {formatDistance(reference.m)}
          </div>
        )}
      </div>
      <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5">
        {onGo && (
          <button
            type="button"
            onClick={onGo}
            data-variant="primary"
            className={PRIMARY}
          >
            <CornerUpRight aria-hidden="true" className={ICON} />
            {t.goHere}
          </button>
        )}
        <button
          type="button"
          onClick={onStart}
          data-variant={onGo ? "secondary" : "primary"}
          className={onGo ? SECONDARY : PRIMARY}
        >
          <CircleDot aria-hidden="true" className={ICON} />
          {t.startHere}
        </button>
        {onAddStop && (
          <button
            type="button"
            onClick={onAddStop}
            data-variant="secondary"
            className={SECONDARY}
          >
            <Plus aria-hidden="true" className={ICON} />
            {t.addStop}
          </button>
        )}
        {save}
      </div>
      {mapsLinks}
    </MapCard>
  );
}
