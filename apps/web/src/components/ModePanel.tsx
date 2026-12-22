"use client";

import { BusFront, Footprints } from "lucide-react";
import type { ReactNode } from "react";
import { DirectionsPanel } from "@/components/DirectionsPanel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Coord, Mode, Resort, Route } from "@/lib/api";
import { useCoarsePointer } from "@/lib/device";
import { formatDistance, formatDuration } from "@/lib/format";
import { type Locale, type Messages, useI18n } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";

export type PanelMode = Mode | "bus";

/** "Walk" plus its time; on phones only the icon and time show, as in Google's mode row (v1.24) */
const tabLabel = (word: string, seconds: number | undefined, locale: Locale) =>
  seconds === undefined ? (
    word
  ) : (
    // spaces outside the spans: inside them, the tab's name reads "Walk8 min"
    <>
      <span className="max-sm:sr-only">{word}</span>{" "}
      <span className="text-xs">{formatDuration(seconds, locale)}</span>
    </>
  );

export type RouteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "success"; data: Route };

export type ModePanelProps = {
  mode: PanelMode;
  onModeChange: (mode: PanelMode) => void;
  resorts: Resort[];
  selectedResortId: string | null;
  onSelectResort: (id: string) => void;
  hasOrigin: boolean;
  route: RouteState;
  /** All routes of the current search (primary first); defaults to the active one. */
  routes?: Route[];
  activeRoute?: number;
  onSelectRoute?: (index: number) => void;
  onHighlightStep?: (range: [number, number] | null) => void;
  onSelectStep?: (coord: Coord, range: [number, number]) => void;
  /** v1.24: each mode's travel time in seconds, shown on its tab once known */
  durations?: Partial<Record<Mode, number>>;
  /** v1.26: the trip has stops, so its list (being edited) leads, above the answer */
  tripFirst?: boolean;
  /** Departure used for "Arrive ~"; defaults to now. */
  departAt?: Date;
  /** Walk mode: ranked resort list replacing the plain picker. */
  rankingPanel?: ReactNode;
  /** Walk mode: the ranking failed, so the plain picker stands in and says why. */
  rankingFailed?: boolean;
  /** Bus mode: shuttle options; the route shown is the walk to the chosen stop. */
  busPanel?: ReactNode;
  endpointTools?: ReactNode;
  /** From/To with Save stars, shown under the tabs once there is an origin. */
  placeStrip?: ReactNode;
  /** Walk: start turn-by-turn navigation on the active route. */
  onStart?: () => void;
  startKind?: "start" | "preview";
};

const LONG_WALK_S = 45 * 60;

const errorText = (error: string, t: Messages) =>
  error === "no_route"
    ? t.noRouteFound
    : error === "routing_unavailable"
      ? t.routingUnavailable
      : t.routeError;

export function ModePanel({
  mode,
  onModeChange,
  resorts,
  selectedResortId,
  onSelectResort,
  hasOrigin,
  route,
  routes,
  activeRoute = 0,
  onSelectRoute = () => {},
  onHighlightStep = () => {},
  onSelectStep,
  durations = {},
  tripFirst = false,
  departAt,
  rankingPanel,
  rankingFailed = false,
  busPanel,
  endpointTools,
  placeStrip,
  onStart,
  startKind,
}: ModePanelProps) {
  const { locale, t } = useI18n();
  const touch = useCoarsePointer();
  // with no chosen time (Walk), "Arrive ~" counts from now, and now moves on while the
  // screen stays open (known C2). useNow reads the clock after mount (the epoch before),
  // so render never reads it: Next flags that as an unstable value.
  const now = useNow(departAt ? null : 30_000);
  const walkStart = now.getTime() === 0 ? null : now;
  const directions =
    route.status === "success" ? (
      <DirectionsPanel
        routes={routes ?? [route.data]}
        activeRoute={activeRoute}
        onSelectRoute={onSelectRoute}
        onHighlightStep={onHighlightStep}
        onSelectStep={onSelectStep}
        departAt={departAt ?? walkStart}
        onStart={onStart}
        startKind={startKind}
      />
    ) : (
      <RouteSummary mode={mode} route={route} />
    );
  return (
    <div className="flex flex-col gap-3">
      <Tabs
        value={mode}
        onValueChange={(value) => onModeChange(value as PanelMode)}
      >
        <TabsList aria-label={t.travelMode} className="w-full">
          <TabsTrigger value="bus" disabled={!busPanel}>
            <BusFront size={16} aria-hidden /> {t.modeBus}
          </TabsTrigger>
          <TabsTrigger value="walk">
            <Footprints size={16} aria-hidden />{" "}
            {tabLabel(t.modeWalk, durations.walk, locale)}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {endpointTools}

      {/* v1.26: the answer comes first (Google's route preview); the trip list, pickers
          and settings follow it */}
      {/* the trip list keeps one place in the tree and the answer moves around it: a list
          that moved would remount and lose its refocus after a stop is removed */}
      {!tripFirst && hasOrigin && mode !== "bus" && directions}
      {/* the trip stays listed, below the answer, while the start is being changed: its
          stops survive (v1.26; Bus: below its options) */}
      {(mode !== "bus" || !hasOrigin || !busPanel) && placeStrip}
      {tripFirst && hasOrigin && mode !== "bus" && directions}
      {!hasOrigin ? (
        !endpointTools && (
          <p className="text-sm text-muted-foreground">
            {touch ? t.setStartHintTouch : t.setStartHint}
          </p>
        )
      ) : mode === "bus" && busPanel ? (
        <>
          {busPanel}
          {placeStrip}
          <RouteSummary mode="walk" route={route} />
        </>
      ) : mode === "walk" && rankingPanel ? (
        rankingPanel
      ) : (
        <div className="flex flex-col gap-1 text-sm font-medium">
          {mode === "walk" && rankingFailed && (
            <p role="alert" className="font-normal text-destructive">
              {t.rankingFallback}
            </p>
          )}
          <label htmlFor="resort-picker">{t.resortWord}</label>
          <select
            id="resort-picker"
            className="rounded-md border bg-background px-2 py-1.5 font-normal"
            value={selectedResortId ?? ""}
            onChange={(e) => onSelectResort(e.target.value)}
          >
            <option value="" disabled>
              {t.chooseResort}
            </option>
            {resorts.map((r) => (
              <option key={r.id} value={r.id}>
                {locale === "ja" ? r.name.ja : r.name.en}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function RouteSummary({ mode, route }: { mode: PanelMode; route: RouteState }) {
  const { locale, t } = useI18n();
  if (route.status === "idle") return null;
  if (route.status === "loading") {
    return <p className="text-sm text-muted-foreground">{t.findingRoute}</p>;
  }
  if (route.status === "error") {
    return (
      <p role="alert" className="text-sm text-destructive">
        {errorText(route.error, t)}
      </p>
    );
  }
  const { durationS, distanceM, steps } = route.data;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-lg font-semibold">
        {t.etaPrefix} {formatDuration(durationS, locale)} ·{" "}
        {formatDistance(distanceM)}
      </p>
      {mode === "walk" && durationS > LONG_WALK_S && (
        <p className="text-sm text-amber-700">{t.longWalkNote}</p>
      )}
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">
          {steps.length} {t.stepsLabel}
        </summary>
        <ol className="mt-2 flex max-h-60 flex-col gap-1 overflow-y-auto text-sm">
          {steps.map((s, i) => (
            // steps have no id and never reorder
            // biome-ignore lint/suspicious/noArrayIndexKey: static list
            <li key={i}>{s.instruction}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}
