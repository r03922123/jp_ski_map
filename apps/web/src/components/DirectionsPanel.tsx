"use client";

import { cn } from "cn";
import { Eye, Navigation } from "lucide-react";
import { useState } from "react";
import { ManeuverIcon } from "@/components/ManeuverIcon";
import type { Coord, Route } from "@/lib/api";
import { formatArrival, formatDistance, formatDuration } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { MODE_COLORS } from "@/lib/mode-colors";

export type DirectionsPanelProps = {
  /** Primary first, then alternates (as drawn on the map). */
  routes: Route[];
  activeRoute: number;
  onSelectRoute: (index: number) => void;
  /** Shape range of the hovered/focused step, or null when none. */
  onHighlightStep: (range: [number, number] | null) => void;
  /** Pan the map to a tapped step's location. */
  onSelectStep?: (coord: Coord, range: [number, number]) => void;
  /** When the trip leaves; null until the clock has been read after mount. */
  departAt: Date | null;
  /** Turn-by-turn navigation along the active route (SPEC-pilot). */
  onStart?: () => void;
  /** "preview" when the phone is known to be far from the route's start */
  startKind?: "start" | "preview";
  /** From a long walk to the buses for the same trip. */
  onSeeBuses?: () => void;
};

const LONG_WALK_S = 45 * 60;
const COLLAPSED_STEPS = 5;

/** A walk this long has a bus in its place: said, with the way there. */
export function LongWalkNote({ onSeeBuses }: { onSeeBuses?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm text-amber-700">{t.longWalkNote}</p>
      {onSeeBuses && (
        <button
          type="button"
          onClick={onSeeBuses}
          className="min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium text-primary hover:bg-muted md:min-h-9"
        >
          {t.seeBuses}
        </button>
      )}
    </div>
  );
}

/** Google-Maps-style directions: headline, then route options that open to their steps. */
export function DirectionsPanel({
  routes,
  activeRoute,
  onSelectRoute,
  onHighlightStep,
  onSelectStep,
  departAt,
  onStart,
  startKind = "start",
  onSeeBuses,
}: DirectionsPanelProps) {
  const { locale, t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  // whether the active option's steps are open: only a click on it opens them
  const [isOpen, setIsOpen] = useState(false);
  const route = routes[activeRoute] ?? routes[0];
  // a route picked on the map, or a new route set, closes them (reset during render)
  const [openedRoute, setOpenedRoute] = useState(route);
  if (openedRoute !== route) {
    setOpenedRoute(route);
    setIsOpen(false);
  }
  if (!route) return null;
  const steps = showAll ? route.steps : route.steps.slice(0, COLLAPSED_STEPS);
  const open = isOpen ? activeRoute : null;
  const toggle = (i: number) => {
    if (i === open) {
      setIsOpen(false);
      return;
    }
    onSelectRoute(i);
    // the click's own route change must not close what it opens
    setOpenedRoute(routes[i]);
    setIsOpen(true);
    setShowAll(false);
  };

  // A fragment: the ETA row must be a direct child of the panel's full-height column,
  // since a sticky element can't leave its parent. It sticks to the bottom of the
  // sheet while it is below the fold, so a small phone's collapsed sheet still shows
  // the trip's answer and its Start (T77).
  return (
    <>
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-2 border-t bg-card px-4 py-2">
        {/* one line in the 84 px bars: the landscape one (BottomSheet slim) and the low sheet (v1.17) */}
        {/* the sheet's answer: a pick below it hands focus here (BottomSheet), and a new
            route in place (another option, mode or start) is announced */}
        <p
          data-sheet-answer
          tabIndex={-1}
          aria-live="polite"
          aria-atomic="true"
          className="m-0 min-w-0 text-[13px] text-mute tabular-nums max-md:[@media(max-height:479px)]:truncate max-md:group-data-[state=low]/sheet:truncate"
        >
          {t.etaPrefix} {/* the one big number on this screen */}
          <span className="text-[32px] leading-10 font-extrabold text-ink">
            {formatDuration(route.durationS, locale)}
          </span>{" "}
          · {formatDistance(route.distanceM)}
        </p>
        {onStart && (
          <button
            type="button"
            aria-label={
              startKind === "preview" ? t.previewNavAria : t.startNavAria
            }
            className="flex shrink-0 items-center gap-1 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground shadow hover:bg-primary/90"
            onClick={onStart}
          >
            {startKind === "preview" ? (
              <>
                <Eye aria-hidden="true" className="size-4" /> {t.previewNav}
              </>
            ) : (
              <>
                <Navigation aria-hidden="true" className="size-4" />{" "}
                {t.startNav}
              </>
            )}
          </button>
        )}
      </div>
      <div className="-mt-2 flex flex-col gap-2">
        <div>
          {route.summary && (
            <p className="text-sm text-muted-foreground">{route.summary}</p>
          )}
          {departAt && (
            <p className="text-sm">
              {t.arrivePrefix} {formatArrival(departAt, route.durationS)}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t.winterSpeedNote}</p>
        </div>

        {route.mode === "walk" && route.durationS > LONG_WALK_S && (
          <LongWalkNote onSeeBuses={onSeeBuses} />
        )}

        <ul aria-label={t.routeOptions} className="flex flex-col gap-1">
          {routes.map((r, i) => {
            const fastestIdx = routes.reduce(
              (best, cur, idx) =>
                cur.durationS < routes[best].durationS ? idx : best,
              0,
            );
            const shortestIdx = routes.reduce(
              (best, cur, idx) =>
                cur.distanceM < routes[best].distanceM ? idx : best,
              0,
            );
            const tag =
              i === fastestIdx
                ? t.tagFastest
                : i === shortestIdx
                  ? t.tagLeastWalking
                  : null;
            return (
              <li key={`${r.durationS}-${r.distanceM}-${i}`}>
                <button
                  type="button"
                  aria-expanded={i === open}
                  aria-current={i === activeRoute || undefined}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm outline-none focus-visible:ring-2",
                    i === activeRoute
                      ? "border-primary bg-blue-50"
                      : "hover:bg-muted",
                  )}
                  onClick={() => toggle(i)}
                >
                  <span className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-white ${MODE_COLORS.walk.bg}`}
                    >
                      🚶 {formatDuration(r.durationS, locale)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDistance(r.distanceM)}
                    </span>
                    {tag && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {tag}
                      </span>
                    )}
                  </span>
                  {r.summary && (
                    <span className="line-clamp-2 min-w-0 break-words text-right text-xs text-muted-foreground">
                      {r.summary}
                    </span>
                  )}
                </button>
                {i === open && (
                  <div className="flex flex-col gap-2 pt-1">
                    <ol
                      aria-label={t.stepsLabel}
                      className="flex flex-col divide-y text-sm"
                    >
                      {steps.map((s, j) => (
                        // steps have no id and never reorder
                        // biome-ignore lint/suspicious/noArrayIndexKey: static list
                        <li key={j}>
                          <button
                            type="button"
                            className="flex w-full items-center gap-3 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted"
                            onMouseEnter={() => onHighlightStep(s.shapeRange)}
                            onMouseLeave={() => onHighlightStep(null)}
                            onFocus={() => onHighlightStep(s.shapeRange)}
                            onBlur={() => onHighlightStep(null)}
                            onClick={() => {
                              onHighlightStep(s.shapeRange);
                              const pt =
                                route.geometry.coordinates[s.shapeRange[0]];
                              if (pt && onSelectStep) {
                                onSelectStep(
                                  { lat: pt[1], lng: pt[0] },
                                  s.shapeRange,
                                );
                              }
                            }}
                          >
                            <ManeuverIcon maneuver={s.maneuver} />
                            <span className="flex-1">{s.instruction}</span>
                            {s.distanceM > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {formatDistance(s.distanceM)}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ol>
                    {!showAll && route.steps.length > COLLAPSED_STEPS && (
                      <button
                        type="button"
                        className="self-start text-sm text-muted-foreground underline"
                        onClick={() => setShowAll(true)}
                      >
                        {t.showAllSteps(route.steps.length)}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
