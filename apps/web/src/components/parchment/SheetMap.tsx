"use client";

import { Minus, Plus } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { Waiting } from "@/components/Waiting";
import type { Resort, ResortSnow, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { lineLights, useLiftClock } from "@/lib/lift-lines";
import { shortResortName } from "@/lib/resort-name";
import { fmtCm } from "@/lib/snow-contract";
import { isStale, readSource, sourceTime } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { BusDots, BusDotsKey } from "./BusDots";
import { BusLines, Footprints, type RoutePath } from "./BusInk";
import { CompassRose } from "./CompassRose";
import { InkGround, InkSki, InkSymbols, InkWater, InkWays } from "./InkLayers";
import {
  type InkLine,
  type Place,
  pointsOf,
  useInkGround,
  useInkGroundClose,
  useInkLines,
  useInkPlaces,
} from "./ink-data";
import { type Name, placeNames, type Rect, type Side } from "./labels";
import type { BusFeature } from "./live";
import { boxOf, type Point, pointOf, SHEET, toSheet } from "./project";
import { GHOST_OPACITY, inkOf } from "./snow-ink";
import { parchmentWords } from "./strings";
import { TripInk } from "./TripInk";
import type { Leg } from "./trip";
import { useMapView } from "./use-map-view";
import {
  clampView,
  type Frame,
  fit,
  GO,
  LEVELS,
  type Level,
  levelOf,
  toScreen,
  type View,
  zoomAt,
} from "./view";

/** The summits to know from the valley floor; every other named one comes closer up. */
const MAIN_PEAKS = new Set([
  "node/3268400982", // Shirouma
  "node/6550847236", // Hakuba-Yari
  "node/3268400965", // Karamatsu
  "node/3268398655", // Goryu
  "node/3268401000", // Kashima-Yari
  "node/3268400978", // Jii
  "node/3261275210", // Norikura
]);
/** The whole valley also shows the ridge, the hills and Lake Kizaki's middle (sheet units). */
const ALSO_SHOWN = { left: 290, right: 1690, bottom: 2800 };
const PHONE = 768;
/** How much of a phone's screen a card may cover: `.pm-card` in parchment.css. */
const CARD_PART = 0.5;

export type Stop = { id: string; at: Point; name: string; nameJa: string };
/** A trip as the sheet shows it: the rides on their roads, and the wait at each change. */
export type DrawnTrip = {
  key: string;
  /** the page was opened on it and on a resort: the resort is what it shows */
  behindResort: boolean;
  rides: { line: string; leg: Leg | null }[];
  waits: { at: Point; text: string }[];
};

function valleyView(resorts: Resort[]) {
  const points = resorts.flatMap((r) => {
    const c = pointOf(r);
    return c ? [toSheet(c)] : [];
  });
  return (frame: Frame): View => {
    const box = points.length
      ? boxOf(points)
      : { left: 800, right: 1600, top: 300, bottom: 2760 };
    return fit(
      {
        ...box,
        left: Math.min(box.left, ALSO_SHOWN.left),
        right: Math.max(box.right, ALSO_SHOWN.right),
        bottom: Math.max(box.bottom, ALSO_SHOWN.bottom),
      },
      frame,
      { left: 0, right: 0, top: 46, bottom: 30 },
    );
  };
}

/**
 * The sheet in its frame: the ink, then the names, then the frame's own line. A resort's label
 * is a real button over the drawing, so its text keeps a readable size at every zoom. It says
 * what the home page's label says: the name and the depth the resort reported.
 */
export function SheetMap({
  resorts,
  snowByResort,
  snowWaiting,
  weatherByResort,
  selectedId,
  onSelect,
  routes,
  chosen,
  chosenStops,
  trip,
  stops,
  buses,
  still,
}: {
  resorts: Resort[];
  snowByResort: Map<string, ResortSnow>;
  snowWaiting: boolean;
  weatherByResort: Map<string, ResortWeather>;
  selectedId: string | null;
  onSelect: (resortId: string) => void;
  routes: RoutePath[];
  chosen: RoutePath | null;
  chosenStops: Point[] | null;
  trip: DrawnTrip | null;
  stops: Stop[];
  /** the bus map, for the buses' roads */
  buses: BusFeature[];
  still: boolean;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const clock = useLiftClock(snowByResort.values());
  const lights = useMemo(
    () => lineLights(snowByResort.values(), clock),
    [snowByResort, clock],
  );
  const now = useNow(60_000);
  const lines = useInkLines();
  const places = useInkPlaces();
  const ground = useInkGround();

  const ski = useMemo(() => {
    const out = new Map<string, InkLine[]>();
    for (const s of lines?.ski ?? []) {
      const own = out.get(s.resort);
      if (own) own.push(s);
      else out.set(s.resort, [s]);
    }
    return out;
  }, [lines]);
  const inkByResort = useMemo(
    () => inkOf(snowByResort.values()),
    [snowByResort],
  );

  const frameRef = useRef<HTMLElement>(null);
  const whole = useMemo(() => valleyView(resorts), [resorts]);
  const { frame, view, drawn, go, nudge, gestures } = useMapView(
    frameRef,
    whole,
    still,
  );
  const level = levelOf(view.k);
  const drawnLevel = levelOf(drawn.k);
  const close = useInkGroundClose(level !== "valley");
  const px = 1 / drawn.k;

  /** The resort's runs and lifts in the part of the frame that no card covers. */
  const resortView = useCallback(
    (id: string, withCard: boolean) => {
      const at = resorts.find((r) => r.id === id);
      const base = at && pointOf(at);
      const own = (ski.get(id) ?? []).flatMap((s) => pointsOf(s.d));
      if (base) own.push(toSheet(base));
      return (f: Frame): View => {
        if (!own.length) return whole(f);
        const box = own.length > 1 ? boxOf(own) : boxAround(own[0], 150);
        return fit(
          box,
          f,
          { left: 26, right: 26, top: 40, bottom: 26 + cardOver(f, withCard) },
          { min: 0.8, max: 2.4 },
        );
      };
    },
    [resorts, ski, whole],
  );

  // the resort the page or its reader chose comes into the frame; closing its card moves nothing,
  // and a level button or key pressed before the ink arrives wins over the initial link
  const inkReady = lines !== undefined;
  const cameFrom = useRef(false);
  const pendingResort = useRef<{ id: string | null; seen: string | null }>({
    id: selectedId,
    seen: selectedId,
  });
  if (pendingResort.current.seen !== selectedId) {
    pendingResort.current = { id: selectedId, seen: selectedId };
  }
  useEffect(() => {
    if (
      !selectedId ||
      pendingResort.current.id !== selectedId ||
      !inkReady ||
      !resorts.length
    )
      return;
    pendingResort.current.id = null;
    if (window.innerWidth < PHONE)
      frameRef.current?.scrollIntoView({ block: "start" });
    go(resortView(selectedId, true), { jump: !cameFrom.current });
  }, [selectedId, inkReady, resorts.length, go, resortView]);
  useEffect(() => {
    cameFrom.current = true;
  }, []);

  // a new trip comes into the frame whole, unless the page was opened on a resort
  const legs = useMemo(() => trip?.rides.map((r) => r.leg) ?? null, [trip]);
  const shownTrip = useRef<string | null>(null);
  const covered = selectedId !== null;
  useEffect(() => {
    if (shownTrip.current === (trip?.key ?? null)) return;
    shownTrip.current = trip?.key ?? null;
    if (!trip || trip.behindResort) return;
    const drawnLegs = trip.rides.flatMap((r) => r.leg ?? []);
    if (!drawnLegs.length) return;
    const road = boxOf(drawnLegs.flatMap((l) => l.points));
    const ends = boxOf(
      drawnLegs.flatMap((l) => [l.stops[0], l.stops[l.stops.length - 1]]),
    );
    pendingResort.current.id = null;
    go((f) => {
      const room = {
        left: 40,
        right: 40,
        top: 46,
        bottom: 34 + cardOver(f, covered),
      };
      const all = fit(road, f, room, { max: 1.1 });
      const fits = (road.bottom - road.top) * all.k <= f.height - 80;
      // a road that leaves the sheet, or is too long for the frame: then its stops of getting on and off
      return fits && road.bottom < SHEET.height
        ? all
        : fit(ends, f, room, { max: 1.1 });
    });
  }, [trip, go, covered]);

  const goTo = (to: Level) => {
    pendingResort.current.id = null;
    if (to === "valley") return go(whole);
    const here = { x: view.x, y: view.y };
    const middle = resorts
      .flatMap((r) => {
        const c = pointOf(r);
        return c ? [{ id: r.id, at: toSheet(c) }] : [];
      })
      .sort((a, b) => away(a.at, here) - away(b.at, here))[0];
    const id = selectedId ?? middle?.id;
    if (!id) return;
    if (to === "resort") return go(resortView(id, !!selectedId));
    const target = resortView(id, !!selectedId);
    go((f) => clampView({ ...target(f), k: GO.area }, f));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey)
      return;
    const step = 80;
    const move = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    const factor = { "+": 1.4, "=": 1.4, "-": 1 / 1.4 }[e.key];
    if (move)
      nudge((v, f) =>
        clampView({ ...v, x: v.x + move[0] / v.k, y: v.y + move[1] / v.k }, f),
      );
    else if (factor) nudge((v, f) => zoomAt(v, f, centreOf(f), factor));
    else if (e.key === "0") go(whole);
    else return;
    pendingResort.current.id = null;
    e.preventDefault();
  };

  const placed = useMemo(
    () =>
      resorts.flatMap((resort) => {
        const coord = pointOf(resort);
        return coord ? [{ resort, at: toSheet(coord) }] : [];
      }),
    [resorts],
  );
  const shownPlaces = useMemo(
    () =>
      (places ?? []).filter((p) =>
        drawnLevel === "valley"
          ? MAIN_PEAKS.has(p.id)
          : drawnLevel === "resort" || p.kind !== "station",
      ),
    [places, drawnLevel],
  );

  // the names: worked out for the drawn view, then carried along while the map moves
  const names = useMemo(() => {
    const at = (p: Point) => toScreen(p, drawn, frame);
    const say = (n: { ja?: string; en?: string }) =>
      (locale === "ja" ? n.ja : n.en) ?? n.ja ?? "";
    const all: (Name & { kind: string; on: Point; sub?: string })[] = [];
    const add = (
      kind: string,
      key: string,
      text: string,
      on: Point,
      how: Partial<Name> & { sub?: string } = {},
    ) =>
      text.length > 1 &&
      all.push({
        kind,
        key: `${kind}:${key}`,
        text,
        on,
        at: at(on),
        size: 12.5,
        gap: 8,
        sides: AROUND,
        ...how,
        extra: how.sub ? how.sub.length * 6.5 + 4 : how.extra,
      });
    for (const { resort: r, at: on } of placed)
      add("resort", r.id, shortResortName(r.name, locale), on, {
        size: 15,
        gap: 13,
        pad: 7,
        extra: 52, // the depth
        slides: true,
        always: true,
        // the runs lie west of most bases, the open valley floor east
        sides: ["right", "left"],
      });
    // the trip next: only a resort's name goes before its wait and its lines
    const spare = placed.map(({ at: on }): Rect => {
      const { x, y } = at(on);
      return [x - 9, y - 9, x + 9, y + 9];
    });
    for (const [i, w] of (trip?.waits ?? []).entries())
      add("wait", `${i}`, w.text, w.at, {
        size: 15,
        gap: 12,
        pad: 6,
        slides: true,
        sides: AROUND,
        spare,
      });
    for (const [i, { line, leg }] of (trip?.rides ?? []).entries()) {
      if (!leg) continue;
      // its name stands anywhere along it, the middle first
      const spots = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9].map(
        (part) => leg.points[Math.round(part * (leg.points.length - 1))],
      );
      const first = spots.find((p) => inFrame(at(p), frame));
      if (first)
        add("ride", `${i}`, line, first, {
          size: 14,
          gap: 10,
          pad: 4,
          or: spots.map(at),
          spare,
        });
    }
    const height = (p: Place) =>
      drawnLevel !== "valley" && p.m ? `${p.m} m` : undefined;
    for (const p of shownPlaces)
      if (MAIN_PEAKS.has(p.id))
        add("peak", p.id, say(p), p, { size: 14, sub: height(p) });
    for (const k of lines?.lakes ?? [])
      if (k.size > 30 || drawnLevel !== "valley")
        add("water", k.ja, say(k), k, {
          size: 13.5,
          slides: k.size > 30,
          gap:
            k.size > 100 && drawnLevel !== "valley"
              ? 0
              : 9 + (k.size * drawn.k) / 3,
          sides: k.size > 100 && drawnLevel !== "valley" ? ["middle"] : AROUND,
        });
    const river = (long: number) => {
      for (const r of lines?.rivers ?? []) {
        if (r.long < long || (long === 500 && r.long > 2000)) continue;
        const on = middleOf(pointsOf(r.d), at, frame);
        if (on) add("water", r.ja, say(r), on, { gap: 7 });
      }
    };
    river(2000);
    if (drawnLevel !== "valley") {
      const pairs = new Set<string>();
      for (const k of lines?.links ?? []) {
        const pair = k.resorts.join();
        if (pairs.has(pair)) continue;
        pairs.add(pair);
        const ends = k.resorts.flatMap((id) => {
          const r = resorts.find((x) => x.id === id);
          return r ? [shortResortName(r.name, locale)] : [];
        });
        add("link", pair, ends.join(" ⇄ "), k, { gap: 14 });
      }
      // a way's two ends are named before anything else beside them
      const ends = new Set(
        lines?.trails.flatMap((w) => [w.from.id, w.to.id]) ?? [],
      );
      const rest = [...shownPlaces]
        .filter((p) => !MAIN_PEAKS.has(p.id))
        .sort(
          (a, b) =>
            Number(ends.has(b.id)) - Number(ends.has(a.id)) ||
            RANK[a.kind] - RANK[b.kind] ||
            (b.m ?? 0) - (a.m ?? 0),
        );
      for (const s of lines?.ski ?? [])
        if (s.type === "gondola" || s.type === "cable_car")
          add("lift", s.id, say(s), halfway(s.d), { gap: 9 });
      const bases = new Set(
        lines?.walks.flatMap((w) => [w.from.en, w.to.en]) ?? [],
      );
      const stopName = (s: Stop) =>
        add("stop", s.id, locale === "ja" ? s.nameJa : s.name, s.at, {
          gap: 9,
          size: 12,
        });
      if (drawnLevel === "resort")
        for (const s of stops) if (bases.has(s.name)) stopName(s);
      for (const p of rest)
        add(p.kind, p.id, say(p), p, { sub: height(p), size: 12.5 });
      if (drawnLevel === "resort") {
        for (const w of lines?.walks ?? [])
          add("walk", w.d, words.onFoot(w.m), halfway(w.d), { size: 12 });
        for (const kind of ["lift", "run"] as const)
          for (const s of lines?.ski ?? [])
            if (
              s.kind === kind &&
              !(s.type === "gondola" || s.type === "cable_car")
            )
              add(kind, s.id, say(s), halfway(s.d), { size: 12, gap: 6 });
        for (const s of stops) if (!bases.has(s.name)) stopName(s);
      }
      river(500);
    }
    const corner = frame.width < 480 ? 58 : 84;
    const spots = placeNames(all, frame, [
      // the zoom buttons: over a phone's card they stand at the top (parchment.css)
      cardOver(frame, selectedId !== null) > 0
        ? [frame.width - 60, 0, frame.width, 108]
        : [
            frame.width - 56,
            frame.height - corner - 100,
            frame.width,
            frame.height,
          ],
      [frame.width - corner, frame.height - corner, frame.width, frame.height],
      // the levels stand in the frame's corner on a wide screen
      ...(frame.width >= 480
        ? ([[0, 0, 252, 66]] as [number, number, number, number][])
        : []),
    ]);
    return { all: all.filter((n) => n.kind !== "resort"), spots };
  }, [
    placed,
    selectedId,
    trip,
    shownPlaces,
    lines,
    stops,
    drawn,
    drawnLevel,
    frame,
    locale,
    resorts,
    words,
  ]);

  const viewBox = [
    drawn.x - frame.width * px,
    drawn.y - frame.height * px,
    2 * frame.width * px,
    2 * frame.height * px,
  ].join(" ");
  const lineLegs = useMemo(
    () =>
      chosen && chosenStops
        ? [{ points: chosen.points, stops: chosenStops }]
        : null,
    [chosen, chosenStops],
  );
  // only a trip drawn from end to end is walked: feet don't jump over a ride
  const tripLegs = useMemo(
    () => (legs?.every((l) => l !== null) ? legs : null),
    [legs],
  );
  // a zoom step of its own, so that a small move doesn't start the walk again
  const walkPx = 2 ** (-Math.round(Math.log2(Math.min(2, drawn.k)) * 2) / 2);

  return (
    <>
      {/* above the frame: on a map this full a key would hide a name */}
      <p className="pm-depth-key" data-depth-key>
        <span>{words.depthKey}</span>
        <span>
          {t.lifts}{" "}
          <b style={{ color: "var(--lift-running, #006341)" }}>
            ━ {t.liftLight.all}
          </b>{" "}
          ·{" "}
          <span style={{ color: "var(--lift-stopped, #766b60)" }}>
            ┄ {t.liftLight.none}
          </span>{" "}
          · ━ {t.liftLight.unknown}
        </span>
        {[...snowByResort.values()].map(
          (s) =>
            s.lifts &&
            s.lifts.records?.some(
              (r) => r.lineId && lights.has(s.resortId + ":" + r.lineId),
            ) && (
              <span key={s.resortId}>
                {s.resortId} · hakubavalley.com ·{" "}
                {sourceTime(s.lifts.asOf, clock, locale)}
              </span>
            ),
        )}
        {placed.some(({ resort: { id } }) => {
          const s = snowByResort.get(id);
          return s?.reportedDepthCm != null && isStale(s.asOf, now);
        }) && <span>{words.oldKey}</span>}
        <BusDotsKey
          features={buses}
          only={chosen?.routeId ?? null}
          still={still}
        />
      </p>
      <figure className="pm-figure">
        <section
          ref={frameRef}
          aria-label={words.mapLabel}
          aria-describedby="parchment-moves"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the map
          tabIndex={0}
          className="pm-sheet"
          data-level={level}
          data-scale={view.k.toFixed(3)}
          data-settled={view === drawn || undefined}
          onKeyDown={onKeyDown}
          {...gestures}
        >
          <div
            aria-hidden="true"
            className="pm-ink"
            style={{
              transform: `translate(${(drawn.x - view.x) * view.k}px, ${(drawn.y - view.y) * view.k}px) scale(${view.k / drawn.k})`,
            }}
          >
            <svg
              aria-hidden="true"
              viewBox={viewBox}
              className="absolute inset-0 size-full"
            >
              {ground && (
                <InkGround
                  away={ground.away}
                  near={drawnLevel !== "valley" && close ? close : ground.near}
                  level={drawnLevel}
                  px={px}
                />
              )}
              {lines && (
                <>
                  <InkWater lines={lines} level={drawnLevel} px={px} />
                  <InkSki
                    lights={lights}
                    ski={ski}
                    inkByResort={inkByResort}
                    level={drawnLevel}
                    px={px}
                  />
                  <InkWays lines={lines} level={drawnLevel} px={px} />
                </>
              )}
              <BusLines
                routes={routes}
                chosen={chosen}
                stops={chosenStops}
                faded={trip !== null}
                px={px}
              />
              {legs && <TripInk legs={legs} px={px} />}
              <InkSymbols
                places={shownPlaces}
                stops={stops}
                level={drawnLevel}
                px={px}
              />
              {placed.map(({ resort, at }) => {
                const on = resort.id === selectedId;
                return (
                  <g
                    key={resort.id}
                    transform={`translate(${at.x} ${at.y}) scale(${px})`}
                  >
                    <circle
                      r={on ? 9 : 7}
                      fill={on ? "#8c3b2a" : "#f2e3c0"}
                      stroke="#3b2a18"
                      strokeWidth={2.2}
                    />
                    <path
                      d="M-3.6 2.4l3.6 -5.4l3.6 5.4z"
                      fill={on ? "#f2e3c0" : "#3b2a18"}
                    />
                  </g>
                );
              })}
            </svg>
            {trip && tripLegs && !still && (
              <Footprints
                key={trip.key}
                id="trip"
                legs={tripLegs}
                rounds={2}
                viewBox={viewBox}
                px={walkPx}
              />
            )}
            {chosen && lineLegs && !still && (
              // a key of its own: another line or direction starts from its first step
              <Footprints
                key={`${chosen.routeId} ${chosen.points.length} ${chosen.points[0]?.x}`}
                id={chosen.routeId}
                legs={lineLegs}
                viewBox={viewBox}
                px={walkPx}
              />
            )}
          </div>
          {names.all.map((n) => {
            const spot = names.spots.get(n.key);
            if (!spot) return null;
            const p = toScreen(n.on, view, frame);
            return (
              <span
                key={n.key}
                data-name={n.kind}
                lang={CJK.test(n.text) ? "ja" : undefined}
                className="pm-name"
                style={{
                  left: p.x,
                  top: p.y,
                  fontSize: n.size,
                  transform: `translate(calc(${SHIFT[spot.side]} + ${spot.dx}px), calc(-50% + ${spot.dy}px))`,
                }}
              >
                {n.text}
                {n.sub && <small> {n.sub}</small>}
              </span>
            );
          })}
          <BusDots
            features={buses}
            view={view}
            frame={frame}
            only={chosen?.routeId ?? null}
            named={level !== "valley" || chosen !== null}
            still={still}
          />
          {placed.map(({ resort: r, at }) => {
            const p = toScreen(at, view, frame);
            const spot = names.spots.get(`resort:${r.id}`);
            const s = snowByResort.get(r.id);
            const closed = weatherByResort.get(r.id)?.isOpen === false;
            const from = readSource(s?.source);
            const provenance =
              from && s
                ? `${{ reported: from.checkedOnly ? t.kindChecked : t.kindUpdated, model: t.kindModel, forecast: t.kindForecast }[from.kind]} · ${from.provider} · ${sourceTime(s.asOf, now, locale)}`
                : undefined;
            return (
              <button
                key={r.id}
                type="button"
                data-parchment-resort={r.id}
                // a map label: it keeps its size, and pm-label::after gives the finger its room
                data-touch-exempt=""
                data-closed={closed || undefined}
                aria-pressed={r.id === selectedId}
                title={provenance}
                aria-label={[
                  locale === "ja" ? r.name.ja : r.name.en,
                  closed && t.closedNow,
                  s && `${t.snowReportedDepth} ${fmtCm(s.reportedDepthCm)}`,
                  provenance,
                ]
                  .filter(Boolean)
                  .join(", ")}
                className="pm-label"
                style={{
                  left: p.x,
                  top: p.y,
                  // out of the frame, and out of the way of the Tab key
                  visibility: spot ? undefined : "hidden",
                  transform:
                    spot &&
                    // Clamp the rendered width, including the current depth and font, to the sheet.
                    `translate(clamp(${6 - p.x}px, calc(${SHIFT[spot.side]} + ${spot.dx}px), calc(${frame.width - p.x - 6}px - 100%)), calc(-50% + ${spot.dy}px))`,
                }}
                onClick={() => onSelect(r.id)}
              >
                <span>{shortResortName(r.name, locale)}</span>
                {s ? (
                  <span
                    data-parchment-depth={s.reportedDepthCm ?? ""}
                    data-stale={isStale(s.asOf, now) || undefined}
                    className="pm-depth"
                  >
                    {fmtCm(s.reportedDepthCm)}
                  </span>
                ) : (
                  snowWaiting && <Waiting className="w-5" />
                )}
              </button>
            );
          })}
          <div aria-hidden="true" className="pm-border" />
          <CompassRose />
          <div className="pm-zoom">
            <button
              type="button"
              aria-label={words.closer}
              onClick={() => nudge((v, f) => zoomAt(v, f, centreOf(f), 1.7))}
            >
              <Plus aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              aria-label={words.further}
              onClick={() =>
                nudge((v, f) => zoomAt(v, f, centreOf(f), 1 / 1.7))
              }
            >
              <Minus aria-hidden="true" className="size-5" />
            </button>
          </div>
        </section>
        <fieldset aria-label={words.level} className="pm-levels">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              data-go-level={l}
              aria-pressed={l === level}
              onClick={() => goTo(l)}
            >
              {words.levels[l]}
            </button>
          ))}
        </fieldset>
        <figcaption className="pm-key">
          <p id="parchment-moves" className="m-0 italic">
            {words.moveMap}
          </p>
          <MapKey words={words} />
        </figcaption>
      </figure>
    </>
  );
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const AROUND: readonly Side[] = ["right", "left", "above", "below"];
const SHIFT: Record<Side, string> = {
  right: "0px",
  left: "-100%",
  above: "-50%",
  below: "-50%",
  middle: "-50%",
};
const RANK: Record<Place["kind"], number> = {
  trailhead: 0,
  hut: 1,
  rail: 2,
  station: 3,
  peak: 4,
  end: 5,
};
/** How much of the frame's foot a resort's card covers. */
const cardOver = (f: Frame, card: boolean) =>
  card && window.innerWidth < PHONE
    ? Math.max(0, f.height - window.innerHeight * (1 - CARD_PART))
    : 0;
const centreOf = (f: Frame): Point => ({ x: f.width / 2, y: f.height / 2 });
const away = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const boxAround = (p: Point, r: number) => ({
  left: p.x - r,
  right: p.x + r,
  top: p.y - r,
  bottom: p.y + r,
});
function halfway(d: string): Point {
  const points = pointsOf(d);
  if (points.length !== 2) return points[points.length >> 1];
  const [a, b] = points;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
const inFrame = (p: Point, f: Frame) =>
  p.x >= 0 && p.y >= 0 && p.x <= f.width && p.y <= f.height;
/** A river's name stands on the part of it that is in sight, near the frame's middle. */
function middleOf(
  points: Point[],
  at: (p: Point) => Point,
  frame: Frame,
): Point | null {
  let best: { off: number; p: Point } | null = null;
  for (const p of points) {
    const s = at(p);
    if (!inFrame(s, frame)) continue;
    const off = Math.hypot(s.x - frame.width / 2, s.y - frame.height * 0.45);
    if (!best || off < best.off) best = { off, p };
  }
  return best?.p ?? null;
}

export function MapKey({
  words,
  only,
}: {
  words: ReturnType<typeof parchmentWords>;
  /** the rows to show; all of them without it */
  only?: string[];
}) {
  const row = (text: string, picture: ReactNode, key: string) =>
    (only?.includes(key) ?? true) && (
      <li key={key} data-key={key}>
        <svg
          aria-hidden="true"
          viewBox="0 0 44 16"
          fill="none"
          strokeLinecap="round"
        >
          {picture}
        </svg>
        {text}
      </li>
    );
  const ink = "#3b2a18";
  return (
    <ul aria-label={words.key}>
      {row(
        words.inkKey,
        <>
          <linearGradient id="parchment-key">
            <stop offset="0" stopColor="#24170b" stopOpacity="0" />
            <stop offset="1" stopColor="#24170b" stopOpacity="0.62" />
          </linearGradient>
          <rect width={44} height={16} fill="url(#parchment-key)" />
          <path d="M3 11Q22 3 41 7" stroke={ink} strokeWidth={1.5} />
        </>,
        "ink",
      )}
      {row(
        words.ghostKey,
        <path
          d="M3 11Q22 3 41 7"
          stroke={ink}
          strokeWidth={1.5}
          strokeDasharray="3 3.4"
          opacity={GHOST_OPACITY}
        />,
        "ghost",
      )}
      {row(
        words.liftKey,
        <>
          <path d="M4 8H40" stroke={ink} strokeWidth={1.5} />
          <path d="M14 5v6M22 5v6M30 5v6" stroke={ink} strokeWidth={1.2} />
          <path d="M2 5h6v6H2zM36 5h6v6h-6z" fill="#f2e3c0" stroke={ink} />
        </>,
        "lift",
      )}
      {row(
        words.runKey,
        <>
          <path d="M3 11Q22 3 41 7" stroke={ink} strokeWidth={5} />
          <path d="M3 11Q22 3 41 7" stroke="#f2e3c0" strokeWidth={2.8} />
        </>,
        "run",
      )}
      {row(
        words.stopKey,
        <g stroke="#8c3b2a" strokeWidth={1.4}>
          <path d="M22 15V8" />
          <circle cx={22} cy={5} r={3.4} fill="#f2e3c0" />
        </g>,
        "stop",
      )}
      {row(
        words.linkKey,
        <path
          d="M3 8H41"
          stroke="#8c3b2a"
          strokeWidth={2.4}
          strokeDasharray="6 5"
        />,
        "link",
      )}
      {row(
        words.walkKey,
        <path
          d="M3 8H41"
          stroke={ink}
          strokeWidth={2.4}
          strokeDasharray="0.1 5"
        />,
        "walk",
      )}
      {row(
        words.trailKey,
        <path
          d="M3 8H41"
          stroke="#5f4527"
          strokeWidth={1.5}
          strokeDasharray="3.5 3.5"
        />,
        "trail",
      )}
    </ul>
  );
}
