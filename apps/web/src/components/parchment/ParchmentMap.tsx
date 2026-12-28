"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { LanguageToggle } from "@/components/LanguageToggle";
import { mirrorUrl } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import { FootprintRouteLayer, type RoutePath } from "./FootprintRouteLayer";
import { display, text } from "./fonts";
import { InkDetailCard } from "./InkDetailCard";
import {
  type BusFeature,
  useLiveBusMap,
  useLiveLine,
  useLiveResorts,
  useLiveSnow,
  useLiveWeather,
} from "./live";
import "./parchment.css";
import { ParchmentReveal } from "./ParchmentReveal";
import { type Point, pointOf, projector, thin } from "./project";
import { parchmentWords } from "./strings";
import { ValleySvgMap } from "./ValleySvgMap";

const REDUCED = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(REDUCED);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

const labelOf = (resortId: string | null) =>
  document.querySelector<HTMLElement>(
    `[data-parchment-resort="${CSS.escape(resortId ?? "")}"]`,
  );

/** On a phone the lines are listed below the map: one chosen there is drawn out of sight. */
const showMap = (still: boolean) =>
  document.querySelector(".pm-map")?.scrollIntoView?.({
    block: "nearest",
    behavior: still ? "auto" : "smooth",
  });

type Shape = RoutePath & { shapeId: string };

/** The bus map's lines and stops on the sheet. */
function drawBuses(
  features: BusFeature[],
  toSheet: (c: { lat: number; lng: number }) => Point,
) {
  const shapes: Shape[] = [];
  const stops = new Map<string, { at: Point; name: string; nameJa: string }>();
  for (const { geometry, properties: p } of features) {
    if (geometry.type === "LineString" && p.routeId && p.shapeId)
      shapes.push({
        routeId: p.routeId,
        shapeId: p.shapeId,
        points: thin(
          geometry.coordinates.map(([lng, lat]) => toSheet({ lat, lng })),
        ),
      });
    if (geometry.type === "Point" && p.stopId) {
      const [lng, lat] = geometry.coordinates;
      const name = p.name ?? p.stopId;
      stops.set(p.stopId, {
        at: toSheet({ lat, lng }),
        name,
        nameJa: p.nameJa || name,
      });
    }
  }
  const routes = [...new Map(shapes.map((s) => [s.routeId, s])).values()].sort(
    (a, b) => a.routeId.localeCompare(b.routeId),
  );
  return { shapes, stops, routes };
}

/** /parchment (SPEC-parchment-map): the live valley on a sheet of old paper. */
export function ParchmentMap({
  initialOpen,
  initialResort,
}: {
  initialOpen: boolean;
  initialResort: string | null;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const still = useReducedMotion();
  const resorts = useLiveResorts();
  const snow = useLiveSnow();
  const weather = useLiveWeather();
  const buses = useLiveBusMap();
  const [selectedId, setSelectedId] = useState(initialResort);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [directionId, setDirectionId] = useState<string | null>(null);
  const line = useLiveLine(routeId);

  const select = (id: string | null) => {
    setSelectedId(id);
    // the address is the view, to send or to reload
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("resort", id);
    else params.delete("resort");
    mirrorUrl(params.size ? `?${params}` : "");
  };
  const close = () => {
    const id = selectedId;
    select(null);
    requestAnimationFrame(() => labelOf(id)?.focus({ preventScroll: true }));
  };

  const toSheet = useMemo(() => {
    const coords = resorts.data?.flatMap((r) => pointOf(r) ?? []) ?? [];
    return coords.length ? projector(coords) : null;
  }, [resorts.data]);
  const drawn = useMemo(
    () =>
      toSheet && buses.data ? drawBuses(buses.data.features, toSheet) : null,
    [buses.data, toSheet],
  );
  const snowByResort = useMemo(
    () => new Map(snow.data?.map((s) => [s.resortId, s])),
    [snow.data],
  );
  const weatherByResort = useMemo(
    () => new Map(weather.data?.resorts.map((w) => [w.resortId, w])),
    [weather.data],
  );

  const direction =
    line.data?.directions.find((d) => d.id === directionId) ??
    line.data?.directions[0] ??
    null;
  const chosen = useMemo(() => {
    if (!routeId || !drawn) return null;
    const own = drawn.shapes.filter((s) => s.routeId === routeId);
    return (
      own.find((s) => direction && s.shapeId.endsWith(`-${direction.id}`)) ??
      own[0] ??
      null
    );
  }, [drawn, routeId, direction]);
  const chosenStops = useMemo(
    () =>
      direction && drawn
        ? direction.stops.flatMap((s) => drawn.stops.get(s.stopId)?.at ?? [])
        : null,
    [direction, drawn],
  );
  const stopName = (s: { stopId: string; name: string }) => {
    const known = drawn?.stops.get(s.stopId);
    return (locale === "ja" ? known?.nameJa : known?.name) ?? s.name;
  };

  const selected = resorts.data?.find((r) => r.id === selectedId);
  const shownId = selected?.id ?? null;
  // on a phone the card covers the lower half: the resort it is about stays above it
  useEffect(() => {
    // braces: a new Chrome's scrollIntoView returns a promise, which React would call as a cleanup
    labelOf(shownId)?.scrollIntoView({ block: "nearest" });
  }, [shownId]);
  const again = (retry: () => void) => (
    <button type="button" className="pm-quiet" onClick={retry}>
      {t.tryAgain}
    </button>
  );

  return (
    <main className={`pm-page ${display.variable} ${text.variable}`}>
      <ParchmentReveal initialOpen={initialOpen} still={still}>
        {(fold) => (
          <div className="pm-layout" data-card={!!selected || undefined}>
            <header className="pm-header">
              <h1 className="pm-title">{words.title}</h1>
              <LanguageToggle compact />
              {fold}
            </header>
            <div className="pm-map">
              {snow.isError && (
                <div role="alert" className="pm-alert">
                  {t.briefFailed} {again(snow.refetch)}
                </div>
              )}
              {resorts.data && toSheet ? (
                <ValleySvgMap
                  resorts={resorts.data}
                  toSheet={toSheet}
                  snowByResort={snowByResort}
                  snowWaiting={snow.isPending}
                  weatherByResort={weatherByResort}
                  selectedId={selected?.id ?? null}
                  onSelect={select}
                >
                  {drawn && (
                    <FootprintRouteLayer
                      routes={drawn.routes}
                      chosen={chosen}
                      stops={chosenStops}
                      still={still}
                    />
                  )}
                </ValleySvgMap>
              ) : (
                <div className="pm-sheet">
                  <div className="absolute inset-0 grid place-content-center p-8 text-center">
                    {resorts.isError ? (
                      <div role="alert">
                        {words.resortsFailed} {again(resorts.refetch)}
                      </div>
                    ) : (
                      <output>{t.loadingWord}</output>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="pm-side">
              {selected ? (
                <InkDetailCard
                  resort={selected}
                  snow={snowByResort.get(selected.id) ?? null}
                  weather={weatherByResort.get(selected.id) ?? null}
                  waiting={snow.isPending}
                  onShare={() => void snow.refetch()}
                  onClose={close}
                />
              ) : (
                <p className="m-0 italic">{words.tapResort}</p>
              )}
              <section aria-labelledby="parchment-lines">
                <h2 id="parchment-lines" className="pm-section-title">
                  {words.lines}
                </h2>
                {buses.isError && (
                  <div role="alert">
                    {t.linesFailed} {again(buses.refetch)}
                  </div>
                )}
                {buses.isPending && <output>{t.loadingWord}</output>}
                {drawn && (
                  <div className="flex flex-wrap gap-1.5">
                    {drawn.routes.map((r) => (
                      <button
                        key={r.routeId}
                        type="button"
                        data-parchment-route={r.routeId}
                        aria-pressed={r.routeId === routeId}
                        className="pm-chip"
                        onClick={() => {
                          setDirectionId(null);
                          setRouteId(r.routeId === routeId ? null : r.routeId);
                          if (r.routeId !== routeId) showMap(still);
                        }}
                      >
                        {r.routeId.toUpperCase()}
                      </button>
                    ))}
                  </div>
                )}
                {routeId && drawn && (
                  <div data-line-detail={routeId} className="mt-3">
                    {line.isPending && <output>{t.loadingWord}</output>}
                    {line.isError && <p role="alert">{t.linesFailed}</p>}
                    {line.data === null && (
                      <p className="m-0">{words.noServiceToday}</p>
                    )}
                    {line.data && direction && (
                      <>
                        {line.data.directions.length > 1 && (
                          <fieldset
                            aria-label={words.direction}
                            className="m-0 mb-2 flex flex-col gap-1.5 border-0 p-0"
                          >
                            {line.data.directions.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                aria-pressed={d.id === direction.id}
                                className={`pm-chip text-left`}
                                onClick={() => setDirectionId(d.id)}
                              >
                                {[d.stops[0], d.stops.at(-1)]
                                  .flatMap((s) => (s ? [stopName(s)] : []))
                                  .join(" → ")}
                                {/* two ways between the same ends differ by their hours */}
                                {d.stops[0]?.first && (
                                  <span className="block text-sm font-normal">
                                    {d.stops[0].first}–{d.stops[0].last}
                                  </span>
                                )}
                              </button>
                            ))}
                          </fieldset>
                        )}
                        <h3 className="m-0 text-base font-bold">
                          {words.stopsInOrder}
                        </h3>
                        <ol
                          data-line-stops
                          className="m-0 list-decimal pl-6 text-[15px]"
                        >
                          {direction.stops.map((s, i) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: a loop stops twice at one place; the order is fixed
                            <li key={i}>{stopName(s)}</li>
                          ))}
                        </ol>
                        {!still && (
                          <p className="mt-2 mb-0 text-sm italic">
                            {words.footprints}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </section>
            </div>
            <footer className="pm-footer">
              {/* a whole page load: the two pages share no state */}
              <a href="/" className="pm-link">
                {words.openMain}
              </a>
              <p data-unofficial className="m-0">
                {words.unofficial}
              </p>
              <p className="m-0">
                Snow: hakubavalley.com, Weathernews · Weather data by
                Open-Meteo.com · Places and roads © OpenStreetMap contributors,
                Overture Maps Foundation, © Foursquare Labs, Inc.
              </p>
            </footer>
          </div>
        )}
      </ParchmentReveal>
    </main>
  );
}
