"use client";

import { Minus, Plus } from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { HeroStat } from "@/components/HeroStat";
import { LanguageToggle } from "@/components/LanguageToggle";
import type { SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { estimatedCm } from "@/components/NewSnow";
import { ShareLink } from "@/components/ShareLink";
import { minus, SkiDayStrip } from "@/components/SkiDayStrip";
import { SourceLabel } from "@/components/SourceLabel";
import type { JapanResort, JapanSnow, ResortReport } from "@/lib/api";
import { type Ground, inBlock } from "@/lib/block";
import { type Locale, useI18n } from "@/lib/i18n";
import { depthText, hasTerrain, JAPAN_PREFIX, runsOpenOf } from "@/lib/japan";
import { snowRecord } from "@/lib/japan-snow";
import { isStale } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { CompassRose } from "./CompassRose";
import { display, text } from "./fonts";
import { hachures, inked, metresAUnit, nearTo, onSheet } from "./hachures";
import { InkGround, InkLand, InkSki, InkSymbols } from "./InkLayers";
import type { InkLine, Strokes } from "./ink-data";
import { type Name, placeNames } from "./labels";
import type { Land } from "./land";
import {
  useGround,
  useLand,
  useLiveForecast,
  useLiveJapan,
  useLiveJapanLines,
  useLiveJapanSnow,
} from "./live";
import { ParchmentFooter } from "./ParchmentFooter";
import { ParchmentReveal } from "./ParchmentReveal";
import { boxOf, type Point, SHEET, thin } from "./project";
import { MapKey } from "./SheetMap";
import type { SnowInk } from "./snow-ink";
import { parchmentWords } from "./strings";
import { useMapView } from "./use-map-view";
import { useMedia } from "./use-media";
import {
  clampView,
  type Frame,
  fitClear,
  minK,
  toScreen,
  type View,
  zoomAt,
} from "./view";
import "./parchment.css";

/** From this many pixels a unit the finer strokes are drawn. */
const CLOSE_K = 0.75;
/** The depth drawn darkest, cm. */
const FULL_CM = 200;
/** The lower right corner, px: the zoom buttons and the compass. */
const BUTTONS = { width: 90, height: 200 };
const AROUND = ["right", "left", "above", "below"] as const;
const SHIFT = {
  right: "0px",
  left: "-100%",
  above: "-50%",
  below: "-50%",
  middle: "-50%",
};
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

/**
 * Nobody reports new snow for these resorts, so here the depth gives the ink: the least that any
 * of a resort's areas reports today. No report, or an old one, stays pale and broken.
 */
export function depthInk(
  report: ResortReport | undefined,
  asOf: string | undefined,
  now: Date,
): SnowInk {
  const cm = report?.spots.flatMap((s) => s.depthCm ?? []) ?? [];
  return cm.length && asOf && !isStale(asOf, now)
    ? { reported: true, tone: Math.min(1, Math.min(...cm) / FULL_CM) }
    : { reported: false };
}

/** OpenStreetMap may have a name in both languages, "ジャンボ, Jumbo": the reader's own of them. */
export function oneName(name: string, locale: Locale): string {
  const parts = name.split(/\s*[,;]\s*/);
  return (
    parts.find((p) => p && CJK.test(p) === (locale === "ja")) ??
    parts[0] ??
    name
  );
}

type Drawn = InkLine & { name: string | null; points: Point[] };
/** The runs and lifts that touch the sheet. */
export function drawnLines(
  { block }: Ground,
  features: SkiLineFeature[],
): Drawn[] {
  return features.flatMap(({ geometry: g, properties: p }) => {
    const area = g.type === "Polygon";
    const coords = area ? g.coordinates[0] : g.coordinates;
    const on = coords.some((c) =>
      inBlock(block, c).every((v) => v > 0 && v < 1),
    );
    if (!on) return [];
    const points = thin(
      coords.map(([lng, lat]) => onSheet(block, lng, lat)),
      3,
    );
    const d = pathOfSteps(points) + (area ? "Z" : "");
    return {
      id: p.id,
      resort: p.resortId,
      kind: p.kind,
      type: p.liftType ?? undefined,
      name: p.name,
      points,
      d,
    };
  });
}
/** As the ink files have it (ink-data.ts `pointsOf`): an M, then steps. */
const pathOfSteps = (points: Point[]) => {
  const at = points.map((p) => [Math.round(p.x), Math.round(p.y)]);
  const steps = at
    .slice(1)
    .map(([x, y], i) => `${x - at[i][0]} ${y - at[i][1]}`);
  return `M${at[0].join(" ")}${steps.length ? `l${steps.join(" ")}` : ""}`;
};

/** /parchment?resort=jp:… (SPEC-parchment-map "Every resort in Japan"): one resort's own sheet. */
export function ResortSheet({
  id,
  initialOpen,
}: {
  id: string;
  initialOpen: boolean;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const resorts = useLiveJapan();
  const snow = useLiveJapanSnow();
  const resort = resorts.data?.find((r) => r.id === id);
  // an indoor slope has no ground to draw
  const flat = resort !== undefined && !hasTerrain(resort);
  const ground = useGround(resort && !flat ? id : null);
  const lines = useLiveJapanLines(
    resort?.bounds ? resort.prefecture.code : null,
  );
  const land = useLand(ground.data?.block ?? null);
  const name = resort?.name[locale];
  const problem = resorts.isError
    ? { text: words.resortsFailed, again: resorts.refetch }
    : ground.isError
      ? { text: words.groundFailed, again: ground.refetch }
      : null;

  return (
    <main className={`pm-page ${display.variable} ${text.variable}`}>
      <ParchmentReveal
        title={name}
        initialOpen={initialOpen}
        keep={{ resort: `${JAPAN_PREFIX}${id}` }}
        still={still}
      >
        {(fold) => (
          <div className="pm-layout">
            <header className="pm-header">
              <h1 className="pm-title">{name ?? words.resortSnow}</h1>
              <LanguageToggle compact />
              {fold}
            </header>
            <div className="pm-map">
              {[
                snow.isError && { text: t.reportsFailed, again: snow.refetch },
                lines.isError && {
                  text: words.linesFailed,
                  again: lines.refetch,
                },
                land.isError && {
                  text: words.landFailed,
                  again: land.refetch,
                },
              ].map(
                (p) =>
                  p && <Problem key={p.text} text={p.text} again={p.again} />,
              )}
              {resort && resorts.data && ground.data ? (
                <Sheet
                  resort={resort}
                  resorts={resorts.data}
                  snow={snow.data}
                  ground={ground.data}
                  features={lines.data?.features}
                  land={land.data ?? null}
                  still={still}
                />
              ) : (
                <div className="pm-sheet">
                  <div className="absolute inset-0 grid place-content-center p-8 text-center">
                    {problem ? (
                      <Problem {...problem} />
                    ) : resorts.data && !resort ? (
                      <p data-no-resort className="m-0">
                        {words.noSuchResort}
                      </p>
                    ) : flat ? (
                      <p data-no-terrain className="m-0">
                        {words.noTerrain}
                      </p>
                    ) : (
                      <output>{t.loadingWord}</output>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="pm-side">
              {resort && (
                <Report
                  resort={resort}
                  snow={snow.data}
                  waiting={snow.isPending}
                />
              )}
              <section aria-labelledby="parchment-blind">
                <h2 id="parchment-blind" className="pm-section-title">
                  {words.blind}
                </h2>
                <ul data-blind-spots className="m-0 list-disc pl-5 text-[15px]">
                  {words.resortBlindSpots.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                  {ground.data && ground.data.block.lift > 1 && (
                    <li data-lifted>
                      {words.liftedSlopes(ground.data.block.lift)}
                    </li>
                  )}
                </ul>
              </section>
              <a href="/parchment?open=1" className="pm-link">
                {words.valleySheet}
              </a>
            </div>
            <ParchmentFooter
              href={
                resort
                  ? `/?${flat ? "" : "view=table&"}jp=${encodeURIComponent(id)}`
                  : undefined
              }
              tiles
              snow="Snow: Weathernews · Weather data by Open-Meteo.com"
            />
          </div>
        )}
      </ParchmentReveal>
    </main>
  );
}

function Problem({ text, again }: { text: string; again: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="pm-alert">
      {text}{" "}
      <button type="button" className="pm-quiet" onClick={() => again()}>
        {t.tryAgain}
      </button>
    </div>
  );
}

/** What the resort reports, in ink; the home page's card has the rest. */
function Report({
  resort,
  snow,
  waiting,
}: {
  resort: JapanResort;
  snow: JapanSnow | undefined;
  waiting: boolean;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const { data: forecast, isError, refetch } = useLiveForecast(resort.id);
  const report = snow?.resorts.find((r) => r.resortId === resort.id);
  const depth = depthText(report);
  const open = runsOpenOf(report);
  const { newSnowCm, newSnowSource, newSnowAsOf, ...air } = snowRecord(
    resort,
    snow,
    forecast,
  );
  const name = resort.name[locale];
  return (
    <section
      aria-label={`${words.resortSnow}: ${resort.name[locale]}`}
      data-ink-card={`${JAPAN_PREFIX}${resort.id}`}
      className="pm-card pm-card-still"
    >
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h2 className="pm-card-title">{name}</h2>
          <p className="m-0 text-sm">
            {[
              resort.name[locale === "ja" ? "en" : "ja"],
              resort.prefecture.name[locale],
            ].join(" · ")}
          </p>
        </div>
        <ShareLink
          title={name}
          text={[name, depth && `${t.snowReportedDepth} ${depth} cm`]
            .filter(Boolean)
            .join(" · ")}
          path={`/parchment?resort=${JAPAN_PREFIX}${resort.id}`}
          className="pm-round"
        />
      </div>
      {waiting ? (
        <output className="block py-4">{t.loadingWord}</output>
      ) : (
        <>
          <p className="mt-2 mb-0 font-bold">
            {open ? t.runsOpen[open] : t.runsOpenUnknown}
          </p>
          {open !== null && depth === null && snow && (
            <SourceLabel source={snow.source} at={snow.asOf} className="mt-1" />
          )}
          <div className="my-3 grid grid-cols-2 items-end gap-x-4 gap-y-2.5">
            <HeroStat
              data-snow-depth=""
              label={t.sortDepth}
              value={depth}
              unit="cm"
              size={depth?.includes("–") ? "second" : "hero"}
              source={depth === null ? null : snow?.source}
              at={depth === null ? null : snow?.asOf}
            />
            <HeroStat
              data-snow-new={newSnowCm === null ? "none" : "model"}
              size="second"
              label={t.newSnow24h}
              value={newSnowCm === null ? null : estimatedCm(newSnowCm)}
              unit=" cm"
              source={newSnowSource}
              at={newSnowAsOf}
              estimate
            />
            <HeroStat
              data-snow-temp=""
              size="line"
              label={t.summitWord}
              value={air.temperatureC === null ? null : minus(air.temperatureC)}
              unit="°"
              source={air.temperatureSource}
              at={air.temperatureAsOf}
            />
          </div>
          {isError && <Problem text={t.forecastFailed} again={refetch} />}
          {forecast?.days[0] && <SkiDayStrip day={forecast.days[0]} />}
          <p data-lift-status="unknown" className="mt-3 mb-0 text-sm">
            {resort.spots.length > 0 ? t.liftsNotReported : t.liftsNotListed}
          </p>
          {resort.website && (
            <a
              href={resort.website}
              target="_blank"
              rel="noopener noreferrer"
              className="pm-link"
            >
              {t.lookOnOfficialSite} ↗
              <span className="sr-only"> {t.opensNewTab}</span>
            </a>
          )}
        </>
      )}
      {/* a whole page load: the two pages share no state */}
      <a href={`/?view=table&jp=${resort.id}`} className="pm-link">
        {words.seeOnMain}
      </a>
    </section>
  );
}

const NO_FEATURES: SkiLineFeature[] = [];

/** The strokes, made after the page has shown the rest: it takes a phone a moment. */
function useStrokes(make: (() => Strokes) | null): Strokes | null {
  const [made, setMade] = useState<{ by: unknown; strokes: Strokes }>();
  useEffect(() => {
    if (!make) return;
    const timer = setTimeout(() => setMade({ by: make, strokes: make() }), 30);
    return () => clearTimeout(timer);
  }, [make]);
  return made?.strokes ?? null;
}

function Sheet({
  resort,
  resorts,
  snow,
  ground,
  features = NO_FEATURES,
  land,
  still,
}: {
  resort: JapanResort;
  resorts: JapanResort[];
  snow: JapanSnow | undefined;
  ground: Ground;
  features: SkiLineFeature[] | undefined;
  /** null: not there yet */
  land: Land | null;
  still: boolean;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const now = useNow(60_000);
  const { block, heights } = ground;
  const unit = metresAUnit(block);

  const lines = useMemo(() => drawnLines(ground, features), [ground, features]);
  const ski = useMemo(() => Map.groupBy(lines, (l) => l.resort), [lines]);
  const own = ski.get(resort.id);
  const placed = useMemo(
    () =>
      resorts
        .filter(hasTerrain) // a label leads to that resort's own sheet
        .map((r) => ({
          resort: r,
          at: onSheet(block, r.coord.lng, r.coord.lat),
        }))
        .filter(
          ({ at }) =>
            at.x > 0 && at.y > 0 && at.x < SHEET.width && at.y < SHEET.height,
        ),
    [resorts, block],
  );
  const inkByResort = useMemo(
    () =>
      new Map(
        snow?.resorts.map((r) => [r.resortId, depthInk(r, snow.asOf, now)]),
      ),
    [snow, now],
  );

  const frameRef = useRef<HTMLElement>(null);
  const whole = useMemo(() => {
    const middle = { x: SHEET.width / 2, y: SHEET.height / 2 };
    const box = boxOf(own?.flatMap((l) => l.points) ?? [middle]);
    const pin = onSheet(block, resort.coord.lng, resort.coord.lat);
    return (f: Frame): View =>
      own
        ? fitClear(
            box,
            pin,
            f,
            { left: 26, right: 26, top: 40, bottom: 40 },
            BUTTONS,
            { max: 2 },
          )
        : clampView({ ...middle, k: 0 }, f);
  }, [own, block, resort]);
  const { frame, view, drawn, go, nudge, gestures } = useMapView(
    frameRef,
    whole,
    still,
  );
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) go(whole, { jump: true }); // the runs came after the ground
  }, [whole, go]);
  const px = 1 / drawn.k;

  const far = useMemo(
    () => () =>
      inked(
        hachures(block, heights, {
          every: Math.max(10, Math.round(10 * unit)),
          close: 9,
          wide: 34,
        }),
      ),
    [block, heights, unit],
  );
  const isClose = drawn.k >= CLOSE_K;
  const near = useMemo(
    () =>
      isClose && lines.length
        ? () => {
            const by = nearTo(
              lines.flatMap((l) => l.points),
              260,
            );
            return inked(
              hachures(
                block,
                heights,
                {
                  every: Math.max(5, Math.round(5 * unit)),
                  close: 5,
                  wide: 17,
                },
                by,
              ),
            );
          }
        : null,
    [isClose, lines, block, heights, unit],
  );
  const strokes = useStrokes(far);
  const fine = useStrokes(near);

  const names = useMemo(() => {
    const at = (p: Point) => toScreen(p, drawn, frame);
    const all: (Name & { kind: string; on: Point; sub?: string })[] =
      placed.map(({ resort: r, at: on }) => ({
        kind: "resort",
        key: `resort:${r.id}`,
        text: r.name[locale],
        on,
        at: at(on),
        size: 15,
        gap: 13,
        pad: 7,
        extra: 60, // the depth
        slides: true,
        always: r.id === resort.id,
        sides: AROUND,
      }));
    for (const cabin of [true, false])
      for (const l of lines) {
        const big = l.type === "gondola" || l.type === "cable_car";
        if (!l.name || big !== cabin || (l.kind === "run" && !isClose))
          continue;
        const [a, b] = [l.points[0], l.points[l.points.length - 1]];
        const on =
          l.points.length === 2
            ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
            : l.points[l.points.length >> 1];
        all.push({
          kind: l.kind,
          key: `line:${l.id}`,
          text: oneName(l.name, locale),
          on,
          at: at(on),
          size: big ? 12.5 : 12,
          gap: 8,
          sides: AROUND,
        });
      }
    const say = (named: { ja: string; en: string }) => named[locale];
    for (const p of land?.places ?? []) {
      all.push({
        kind: p.kind,
        key: p.id,
        text: say(p),
        sub: p.m ? `${p.m} m` : undefined,
        extra: p.m ? 36 : undefined, // the height
        on: p,
        at: at(p),
        size: 12.5,
        gap: 9,
        sides: AROUND,
      });
    }
    for (const w of land?.waters ?? [])
      all.push({
        kind: "water",
        key: `water:${w.key}`,
        text: say(w),
        on: w.on,
        at: at(w.on),
        size: 12.5,
        gap: 6,
        sides: ["middle", ...AROUND],
      });
    for (const river of land?.rivers ?? []) {
      const on = river.points[river.points.length >> 1];
      all.push({
        kind: "water",
        key: `river:${river.key}`,
        text: say(river),
        on,
        at: at(on),
        size: 12.5,
        gap: 7,
        sides: AROUND,
      });
    }
    const spots = placeNames(all, frame, [
      [
        frame.width - BUTTONS.width,
        frame.height - BUTTONS.height,
        frame.width,
        frame.height,
      ],
    ]);
    return { spots, all: all.filter((n) => n.kind !== "resort") };
  }, [placed, lines, land, drawn, frame, locale, resort.id, isClose]);

  const middle = (f: Frame) => ({ x: f.width / 2, y: f.height / 2 });
  const move = (next: (v: View, f: Frame) => View) => {
    moved.current = true;
    nudge(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey)
      return;
    const step = {
      ArrowLeft: [-80, 0],
      ArrowRight: [80, 0],
      ArrowUp: [0, -80],
      ArrowDown: [0, 80],
    }[e.key];
    const factor = { "+": 1.4, "=": 1.4, "-": 1 / 1.4 }[e.key];
    if (step)
      move((v, f) =>
        clampView({ ...v, x: v.x + step[0] / v.k, y: v.y + step[1] / v.k }, f),
      );
    else if (factor) move((v, f) => zoomAt(v, f, middle(f), factor));
    else if (e.key === "0") go(whole);
    else return;
    e.preventDefault();
  };
  const label = words.resortMapLabel(resort.name[locale]);

  return (
    <>
      <p className="pm-depth-key" data-depth-key>
        <span>{words.depthKey}</span>
        {snow && isStale(snow.asOf, now) && <span>{words.oldKey}</span>}
      </p>
      <figure className="pm-figure">
        <section
          ref={frameRef}
          aria-label={label}
          aria-describedby="parchment-moves"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the map
          tabIndex={0}
          className="pm-sheet"
          // the whole sheet in view: a finger going up or down scrolls the page (parchment.css)
          data-level={view.k <= minK(frame) * 1.02 ? "valley" : "resort"}
          data-scale={view.k.toFixed(3)}
          data-settled={view === drawn || undefined}
          onKeyDown={onKeyDown}
          onPointerDownCapture={() => {
            moved.current = true;
          }}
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
              viewBox={[
                drawn.x - frame.width * px,
                drawn.y - frame.height * px,
                2 * frame.width * px,
                2 * frame.height * px,
              ].join(" ")}
              className="absolute inset-0 size-full"
            >
              {strokes && (
                <InkGround
                  away={isClose && fine ? fine : strokes}
                  near={NO_STROKES}
                  level={isClose ? "resort" : "area"}
                  px={px}
                />
              )}
              {land && <InkLand land={land} close={isClose} px={px} />}
              <InkSki
                ski={ski}
                inkByResort={inkByResort}
                level="resort"
                px={px}
                unitM={unit}
              />
              {land && (
                <InkSymbols
                  places={land.places}
                  stops={NO_STOPS}
                  level={isClose ? "resort" : "area"}
                  px={px}
                />
              )}
              {placed.map(({ resort: r, at }) => (
                <circle
                  key={r.id}
                  cx={at.x}
                  cy={at.y}
                  r={(r.id === resort.id ? 8 : 6) * px}
                  fill={r.id === resort.id ? "#8c3b2a" : "#f2e3c0"}
                  stroke="#3b2a18"
                  strokeWidth={2.2 * px}
                />
              ))}
            </svg>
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
          {placed.map(({ resort: r, at }) => {
            const spot = names.spots.get(`resort:${r.id}`);
            const p = toScreen(at, view, frame);
            const depth = depthText(
              snow?.resorts.find((x) => x.resortId === r.id),
            );
            return (
              // a neighbour's label leads to its own sheet
              <a
                key={r.id}
                href={`/parchment?open=1&resort=${JAPAN_PREFIX}${r.id}`}
                data-parchment-resort={`${JAPAN_PREFIX}${r.id}`}
                data-touch-exempt=""
                aria-current={r.id === resort.id ? "page" : undefined}
                aria-label={[
                  r.name[locale],
                  depth && `${t.snowReportedDepth} ${depth} cm`,
                ]
                  .filter(Boolean)
                  .join(", ")}
                className="pm-label"
                draggable={false}
                style={{
                  left: p.x,
                  top: p.y,
                  visibility: spot ? undefined : "hidden",
                  transform:
                    spot &&
                    `translate(clamp(${6 - p.x}px, calc(${SHIFT[spot.side]} + ${spot.dx}px), calc(${frame.width - p.x - 6}px - 100%)), calc(-50% + ${spot.dy}px))`,
                }}
              >
                <span>{r.name[locale]}</span>
                {depth && (
                  <span
                    data-parchment-depth={depth}
                    data-stale={(snow && isStale(snow.asOf, now)) || undefined}
                    className="pm-depth"
                  >
                    {depth} cm
                  </span>
                )}
              </a>
            );
          })}
          <div aria-hidden="true" className="pm-border" />
          <CompassRose />
          <div className="pm-zoom">
            <button
              type="button"
              aria-label={words.closer}
              onClick={() => move((v, f) => zoomAt(v, f, middle(f), 1.7))}
            >
              <Plus aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              aria-label={words.further}
              onClick={() => move((v, f) => zoomAt(v, f, middle(f), 1 / 1.7))}
            >
              <Minus aria-hidden="true" className="size-5" />
            </button>
          </div>
        </section>
        <figcaption className="pm-key">
          <p id="parchment-moves" className="m-0 italic">
            {words.moveMap}
          </p>
          <MapKey
            words={{
              ...words,
              inkKey: words.depthInkKey,
              ghostKey: words.noDepthKey,
              trailKey: words.pathKey,
            }}
            only={[
              "ink",
              "ghost",
              "lift",
              "run",
              ...(land && isClose ? ["trail"] : []),
            ]}
          />
        </figcaption>
      </figure>
    </>
  );
}
const NO_STROKES: Strokes = [];
const NO_STOPS: { id: string; at: Point }[] = [];
