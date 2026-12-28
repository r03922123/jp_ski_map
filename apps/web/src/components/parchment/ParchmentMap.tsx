"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { LanguageToggle } from "@/components/LanguageToggle";
import type { Resort } from "@/lib/api";
import { mirrorUrl } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import type { RoutePath } from "./BusInk";
import { display, text } from "./fonts";
import { InkDetailCard } from "./InkDetailCard";
import {
  type BusFeature,
  useLiveBusMap,
  useLiveLine,
  useLiveResorts,
  useLiveSnow,
  useLiveTrip,
  useLiveWeather,
} from "./live";
import "./parchment.css";
import { ParchmentReveal } from "./ParchmentReveal";
import { pointOf, thin, toSheet } from "./project";
import { type DrawnTrip, SheetMap, type Stop } from "./SheetMap";
import { parchmentWords } from "./strings";
import { TripForm, TripWords } from "./TripWords";
import { changesOf, legOf, type Shape, shapeOf } from "./trip";

const REDUCED = "(prefers-reduced-motion: reduce)";
/** Where the card lies over the map's lower half (parchment.css). */
const PHONE = "(width < 48rem)";
const useMedia = (media: string) =>
  useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(media);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(media).matches,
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

const NO_RESORTS: Resort[] = [];
const NO_STOPS: Stop[] = [];
const NO_FEATURES: BusFeature[] = [];
const NO_ROUTES: RoutePath[] = [];

/** The bus map's lines and stops on the sheet. */
function drawBuses(features: BusFeature[]) {
  const shapes: Shape[] = [];
  const stops = new Map<string, Stop>();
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
        id: p.stopId,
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
  initialFrom = null,
  initialTo = null,
}: {
  initialOpen: boolean;
  initialResort: string | null;
  initialFrom?: string | null;
  initialTo?: string | null;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const still = useMedia(REDUCED);
  const phone = useMedia(PHONE);
  const resorts = useLiveResorts();
  const snow = useLiveSnow();
  const weather = useLiveWeather();
  const buses = useLiveBusMap();
  const [selectedId, setSelectedId] = useState(initialResort);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [directionId, setDirectionId] = useState<string | null>(null);
  const line = useLiveLine(routeId);

  const [chosenEnds, setEnds] = useState({ from: initialFrom, to: initialTo });
  // how often the page itself put the trip away: each time From and To are new boxes
  const [cleared, setCleared] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  // still the trip of the address, or one that was asked for on the page
  const [asOpened, setAsOpened] = useState(true);

  // the address is the view, to send or to reload
  const mirror = (values: Record<string, string | null>) => {
    const params = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(values))
      if (value) params.set(name, value);
      else params.delete(name);
    mirrorUrl(params.size ? `?${params}` : "");
  };
  // on a phone a card would cover the trip, so there it is one or the other
  const select = (id: string | null) => {
    if (id && tripFirst) clearTrip();
    setSelectedId(id);
    mirror({ resort: id });
  };
  // a trip or a line: choosing the one puts the other away
  const chooseTrip = (from: string | null, to: string | null) => {
    setEnds({ from, to });
    setDay(null);
    setAsOpened(false);
    if (from && to) setRouteId(null);
    mirror({ from, to });
    if (phone && ((from && to) || tripFirst)) {
      setSelectedId(null);
      mirror({ resort: null });
    }
  };
  const clearTrip = () => {
    chooseTrip(null, null);
    setCleared((n) => n + 1);
  };
  const chooseLine = (id: string | null) => {
    setDirectionId(null);
    setRouteId(id);
    if (id) clearTrip();
  };
  const close = () => {
    const id = selectedId;
    select(null);
    requestAnimationFrame(() => labelOf(id)?.focus({ preventScroll: true }));
  };

  const drawn = useMemo(
    () => (buses.data ? drawBuses(buses.data.features) : null),
    [buses.data],
  );
  const stopMarks = useMemo(
    () => (drawn ? [...drawn.stops.values()] : NO_STOPS),
    [drawn],
  );
  const snowByResort = useMemo(
    () => new Map(snow.data?.map((s) => [s.resortId, s])),
    [snow.data],
  );
  const weatherByResort = useMemo(
    () => new Map(weather.data?.resorts.map((w) => [w.resortId, w])),
    [weather.data],
  );

  // an id the API doesn't know is no end of a trip
  const known = (id: string | null) =>
    resorts.data?.find((r) => r.id === id) ?? null;
  const from = known(chosenEnds.from);
  const to = chosenEnds.to === from?.id ? null : known(chosenEnds.to);
  // an address can hold a trip and a resort: on a phone the trip is shown
  const tripFirst = phone && from !== null && to !== null;
  const openedOnResort = known(initialResort) !== null && !tripFirst;
  const [start, end] = [from && pointOf(from), to && pointOf(to)];
  const trip = useLiveTrip(start && end ? { from: start, to: end } : null, day);
  const rides = trip.data?.result.journeys[0]?.rides;
  const drawnTrip = useMemo((): DrawnTrip | null => {
    if (!rides || !drawn || !trip.data) return null;
    const { lines } = trip.data;
    return {
      key: rides.map((r) => `${r.routeId} ${r.departs.at}`).join(),
      behindResort: asOpened && openedOnResort,
      rides: rides.map((r) => ({
        line: r.routeId.toUpperCase(),
        leg: legOf(
          r,
          lines.get(r.routeId) ?? null,
          drawn.shapes,
          (id) => drawn.stops.get(id)?.at,
        ),
      })),
      waits: changesOf(rides).flatMap(({ ride, waitMin }) =>
        ride.board.coord
          ? [{ at: toSheet(ride.board.coord), text: words.wait(waitMin) }]
          : [],
      ),
    };
  }, [rides, trip.data, drawn, words, asOpened, openedOnResort]);
  const tripLegs = useMemo(
    () =>
      drawnTrip?.rides.map((r) => r.leg) ??
      // without the bus map no ride can be drawn, and the words say so
      (buses.isError && rides ? rides.map(() => null) : null),
    [drawnTrip, buses.isError, rides],
  );

  const direction =
    line.data?.directions.find((d) => d.id === directionId) ??
    line.data?.directions[0] ??
    null;
  const chosen = useMemo(() => {
    if (!routeId || !drawn) return null;
    return (
      (direction && shapeOf(drawn.shapes, routeId, direction.id)) ??
      drawn.shapes.find((s) => s.routeId === routeId) ??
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

  const selected = tripFirst ? null : known(selectedId);
  const again = (retry: () => void) => (
    <button type="button" className="pm-quiet" onClick={retry}>
      {t.tryAgain}
    </button>
  );

  return (
    <main className={`pm-page ${display.variable} ${text.variable}`}>
      <ParchmentReveal
        initialOpen={initialOpen}
        keep={{
          resort: initialResort,
          from: initialFrom,
          to: initialTo,
        }}
        still={still}
      >
        {(fold) => (
          <div className="pm-layout" data-card={!!selected || undefined}>
            <header className="pm-header">
              <h1 className="pm-title">{words.title}</h1>
              <LanguageToggle compact />
              {fold}
            </header>
            <TripForm
              resorts={resorts.data ?? NO_RESORTS}
              from={from?.id ?? null}
              to={to?.id ?? null}
              onChoose={chooseTrip}
              cleared={cleared}
              trip={trip}
              day={day}
              onDay={(next) => {
                setDay(next);
                setAsOpened(false);
              }}
            />
            <div className="pm-map">
              {snow.isError && (
                <div role="alert" className="pm-alert">
                  {t.briefFailed} {again(snow.refetch)}
                </div>
              )}
              {resorts.data ? (
                <SheetMap
                  resorts={resorts.data}
                  snowByResort={snowByResort}
                  snowWaiting={snow.isPending}
                  weatherByResort={weatherByResort}
                  selectedId={selected?.id ?? null}
                  onSelect={select}
                  routes={drawn?.routes ?? NO_ROUTES}
                  chosen={chosen}
                  chosenStops={chosenStops}
                  trip={drawnTrip}
                  stops={stopMarks}
                  buses={buses.data?.features ?? NO_FEATURES}
                  still={still}
                />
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
                !rides && <p className="m-0 italic">{words.tapResort}</p>
              )}
              {trip.data && rides && from && to && (
                <>
                  <TripWords
                    data={trip.data}
                    ends={[from, to]}
                    legs={tripLegs}
                    stopName={stopName}
                  />
                  {!still && tripLegs?.every((l) => l !== null) && (
                    <p className="m-0 text-sm italic">{words.tripFootprints}</p>
                  )}
                </>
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
                          chooseLine(r.routeId === routeId ? null : r.routeId);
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
              <section aria-labelledby="parchment-blind">
                <h2 id="parchment-blind" className="pm-section-title">
                  {words.blind}
                </h2>
                <ul data-blind-spots className="m-0 list-disc pl-5 text-[15px]">
                  {words.blindSpots.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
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
              <p data-ink-credits className="m-0">
                Runs and lifts:{" "}
                <a href="https://openskimap.org">OpenSkiMap.org</a> /
                OpenSkiData. Peaks, water, huts, trails and runs:{" "}
                <a href="https://www.openstreetmap.org/copyright">
                  © OpenStreetMap contributors (ODbL)
                </a>
                . Slopes: produced using Copernicus WorldDEM-30 © DLR e.V.
                2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided
                under COPERNICUS by the European Union and ESA; all rights
                reserved (
                <a href="https://github.com/r03922123/jp_ski_map/blob/main/DATA-LICENSES.md#terrain">
                  licences
                </a>
                ).
              </p>
            </footer>
          </div>
        )}
      </ParchmentReveal>
    </main>
  );
}
