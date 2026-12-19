"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BusFront,
  CableCar,
  Layers,
  LocateFixed,
  Mountain,
  Route,
  Video,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { BusPanel } from "@/components/BusPanel";
import { Hero, heroPose } from "@/components/HeroMarker";
import { ImportDialog } from "@/components/ImportDialog";
import { ModePanel } from "@/components/ModePanel";
import { PilotScreens } from "@/components/PilotScreens";
import { PinCard } from "@/components/PinCard";
import { PlaceCard } from "@/components/PlaceCard";
import { RankingPanel } from "@/components/RankingPanel";
import { SaveButton } from "@/components/SaveButton";
import { SavedPanel } from "@/components/SavedPanel";
import { SearchBox } from "@/components/SearchBox";
import { StampMoment } from "@/components/StampMoment";
import {
  AddDestinationButton,
  SavedButton,
  SwapButton,
  TripCard,
} from "@/components/TripCard";
import { DestinationBox, TripPanel } from "@/components/TripPanel";
import { VillageGuide } from "@/components/VillageGuide";
import {
  type Bbox,
  busMapQuery,
  type Coord,
  resortsQuery,
  type Suggestion,
  weatherQuery,
} from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { usePilotMap } from "@/lib/nav/use-pilot-map";
import { usePilotSession } from "@/lib/nav/use-pilot-session";
import {
  kindFromSuggestion,
  placeAt,
  useSaved,
  visibleMarkers,
} from "@/lib/saved-places";
import { shownTrip } from "@/lib/trip-places";
import { DEFAULT_RANK, type RankOptions } from "@/lib/url-state";
import { useBusTrip } from "@/lib/use-bus-trip";
import { useLodging, useRanking } from "@/lib/use-lists";
import { useMapCard } from "@/lib/use-map-card";
import { useModeDurations, useRoutes } from "@/lib/use-routes";
import { pinPlace, type TripEvent, useTrip } from "@/lib/use-trip";
import { useViewUrl } from "@/lib/use-view-url";

// MapLibre needs WebGL and `window`, so the map is rendered in the browser only.
const MapView = dynamic(() => import("./MapView"), { ssr: false });

export function MapShell() {
  const [loaded, setLoaded] = useState(false);
  const [routeSetup, setRouteSetup] = useState(false);
  const [explorePlace, setExplorePlace] = useState<Suggestion | null>(null);
  const [mapEndpoint, setMapEndpoint] = useState<"from" | "to" | null>(null);
  const planRouteButton = useRef<HTMLButtonElement>(null);
  const tripHeader = useRef<HTMLDivElement>(null);
  function focusTripHeader() {
    requestAnimationFrame(() => tripHeader.current?.focus());
  }
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  function locateMe() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocateError("Location is unavailable in this browser.");
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const coord = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        edit({
          type: "startSet",
          start: { by: "pin", pin: { coord, name: "Your location" } },
        });
        setFlyTo(coord);
      },
      () => {
        setLocating(false);
        setLocateError("Could not get your location.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }
  function closeRouteSetup(reason: "back" | "cancel") {
    setRouteSetup(false);
    setMapEndpoint(null);
    if (reason === "cancel") edit({ type: "tripCancelled" });
    requestAnimationFrame(() => {
      (planRouteButton.current ?? tripHeader.current)?.focus();
    });
  }
  const trip = useTrip();
  const {
    mode,
    origin,
    originName,
    searchLabel,
    searchKey,
    focusedSearchKey,
    filledStops,
  } = trip;
  // Saved panel: open, and optionally focused on one place (a tapped saved marker)
  const [savedOpen, setSavedOpen] = useState(false);
  const [savedFocus, setSavedFocus] = useState<string | null>(null);
  // a shared list waiting for the user to confirm (`#import=…`)
  const [importCode, setImportCode] = useState<string | null>(null);
  // T5: what an import added, shown at the top of Saved until it closes, by any route (its
  // ✕, the Saved toggle, Start from, Go here, Add destination; review of #118)
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!savedOpen) setSavedNotice(null);
  }, [savedOpen]);
  const [flyTo, setFlyTo] = useState<Coord | null>(null);
  const [view, setView] = useState<{ bbox: Bbox; zoom: number } | null>(null);
  const [rankOptions, setRankOptions] = useState<RankOptions>(DEFAULT_RANK);
  const linkRead = useViewUrl({
    trip,
    rankOptions,
    setRankOptions,
    setImportCode,
  });

  const resorts = useQuery(resortsQuery);
  const weather = useQuery(weatherQuery);
  const lodgingPins = useLodging(view);
  const { ranking, rankingState } = useRanking(mode, origin, rankOptions);

  const savedState = useSaved();
  // Night bus: the shown trip reads it (night buses draw no trip), then the bus answers
  const [showNight, setShowNight] = useState(false);
  const [meeting, setMeeting] = useState<{ at: string; name: string } | null>(
    null,
  );
  const [layersOpen, setLayersOpen] = useState(false);
  const [style, setStyle] = useState("Alpine");
  useBackToClose(layersOpen, () => setLayersOpen(false));
  const [showCams, setShowCams] = useState(false);
  const [showSkiLines, setShowSkiLines] = useState(false);
  const [showBusLines, setShowBusLines] = useState(false);
  const [routeFilter, setRouteFilter] = useState("");
  const network = useQuery({ ...busMapQuery, enabled: showBusLines });
  const routeIds = [
    ...new Set(
      network.data?.features.flatMap((f) =>
        f.properties.routeId ? [f.properties.routeId] : [],
      ) ?? [],
    ),
  ].sort();
  const [show3D, setShow3D] = useState(false);
  const [tripHeaderHeight, setTripHeaderHeight] = useState(56);
  const {
    selectedResortId,
    routeMode,
    target,
    sharedTarget,
    destinationMarker,
    busPlace,
    busChoice,
    busStop,
    onlyResortId,
    fromPlace,
    toPlace,
    showToBox,
    tripStops,
    stopBoxOpen,
    shownResortIds,
    hasDestination,
    destinationLoading,
    canAddStop,
    canSwap,
    destinationKey,
    routeKey,
  } = shownTrip(trip, { resorts, ranking, savedState, showNight });
  const {
    rideRoute,
    rideLeg,
    results: busResults,
    basis: busBasis,
    departAt,
    setDepartAt,
    seasonSpan,
    freeOnly,
    setFreeOnly,
  } = useBusTrip({
    mode,
    origin,
    originName,
    busPlace,
    busChoice,
    busStop,
    showNight,
  });

  // With stops (walk) the route is one trip through them; no alternates then.
  const viaStops = mode === "bus" ? [] : filledStops.map((s) => s.coord);
  const {
    routes,
    routeState,
    isPending: routePending,
    activeRoute,
    setActiveRoute,
    highlight,
    setHighlight,
  } = useRoutes({ mode, routeMode, origin, target, viaStops });
  const durations = useModeDurations({
    origin,
    target: sharedTarget,
    viaStops: filledStops.map((s) => s.coord),
  });

  const routeData = routeState.status === "success" ? routeState.data : null;

  const session = usePilotSession({
    resorts: resorts.data,
    routes,
    activeRoute,
    target,
    viaStops,
    busChoice,
    rideRoute,
  });
  const {
    pilot,
    pilotRoute,
    piloting,
    following,
    setFollowing,
    busPlan,
    busState,
    busPhase,
    pastWalk,
    busNote,
    pilotAvailable,
    proximity,
    startPilot,
    startBusPilot,
  } = session;
  // SPEC-game-theme: the rider's pose follows the trip
  const pose = heroPose({
    mode: busPlan ? "bus" : "walk",
    phase: pilot.phase,
    bus: busPhase ?? undefined,
  });
  const { busRide, mapPilot } = usePilotMap({
    pilot,
    piloting,
    busPlan,
    busState,
    following,
    setFollowing,
    pose,
  });
  // the one bus line the map draws (the journey's, or the chosen option's preview)
  const mapRide = busRide ?? (pilotRoute ? null : rideLeg);
  const routeLayers = [
    ...routes.map((_, i) =>
      mode === "bus" ? "walk" : i === activeRoute ? "primary" : "alternate",
    ),
    ...(rideLeg ? ["ride"] : []),
  ].join(",");

  const viewCentre = view
    ? {
        lat: (view.bbox.south + view.bbox.north) / 2,
        lng: (view.bbox.west + view.bbox.east) / 2,
      }
    : null;
  // An open stop box takes map taps only while it is on screen (SPEC-web-app v1.4).
  const placingStop = stopBoxOpen && !piloting && !savedOpen;
  const world = {
    resorts: resorts.data,
    savedPlaces: savedState.places,
    fromPlace,
    toPlace,
    placingStop,
  };
  // the panel an edit opens is the shell's to open
  const edit = (event: TripEvent) => {
    const opens = trip.edit(event, world);
    if (opens?.panel === "resortCard") card.openResort(opens.id);
    if (opens?.panel === "saved") {
      setSavedFocus(opens.id);
      setSavedOpen(true);
    }
  };
  const clearTo = () => edit({ type: "destinationCleared" });
  function pickEndpoint(coord: Coord, name: string | null = null) {
    if (mapEndpoint === "from") {
      edit({ type: "startSet", start: { by: "pin", pin: { coord, name } } });
    } else if (mapEndpoint === "to") {
      edit({
        type: "destinationChosen",
        place: { ...pinPlace({ coord, name }), kind: "place" },
      });
    }
    setMapEndpoint(null);
    focusTripHeader();
  }
  const chooseResort = (id: string) => edit({ type: "resortChosen", id });
  const toEmptiedSinceLink = useRef(false);
  if (linkRead && !hasDestination) toEmptiedSinceLink.current = true;
  useBackToClose(routeSetup || explorePlace !== null, () => {
    if (explorePlace) {
      setExplorePlace(null);
      focusTripHeader();
    } else closeRouteSetup("back");
  });
  // Picking the first destination on the map turns the picker entry into
  // the destination entry. Back can then clear To without closing setup.
  const pickingFirstDestination = mapEndpoint === "to" && !hasDestination;
  useBackToClose(
    pickingFirstDestination || (hasDestination && toEmptiedSinceLink.current),
    () => {
      if (pickingFirstDestination) setMapEndpoint(null);
      else clearTo();
    },
  );
  useBackToClose(mapEndpoint !== null && !pickingFirstDestination, () =>
    setMapEndpoint(null),
  );
  useBackToClose(savedOpen, () => setSavedOpen(false));
  useBackToClose(piloting, session.exitPilot);
  const card = useMapCard({
    resorts: resorts.data,
    weather: weather.data,
    piloting,
    onResortDirections: (id) => {
      chooseResort(id);
      if (!origin) setRouteSetup(true);
    },
    onBusStop: (stop, from) => {
      setExplorePlace(null);
      setSavedOpen(false);
      setRouteSetup(true);
      setShowNight(false);
      edit({ type: "modeChanged", mode: "bus" });
      edit({ type: "departureChanged" });
      if (from)
        edit({
          type: "startSet",
          start: { by: "pin", pin: { coord: stop.coord, name: stop.name } },
        });
      else
        edit({
          type: "destinationChosen",
          place: {
            id: stop.stopId,
            kind: "stop",
            coord: stop.coord,
            name: stop.name,
          },
        });
    },
    pinCard: (pin, close) => {
      // the pin card's buttons edit the trip and close the card
      const pinEdit = (event: TripEvent) => () => {
        edit(event);
        close();
      };
      return (
        <PinCard
          name={pin.name}
          coord={pin.coord}
          onClose={close}
          onStart={pinEdit({ type: "startSet", start: { by: "pin", pin } })}
          onGo={
            // Bus has no "go here": its destination comes from the swap or another tab.
            // When a destination is already selected and no start is set yet, dropping a pin
            // is for picking the starting point, so hide "Go here".
            mode === "bus" || (hasDestination && !origin)
              ? undefined
              : pinEdit({ type: "pointChosen", point: pin })
          }
          onAddStop={
            canAddStop
              ? pinEdit({ type: "stopAdded", place: pinPlace(pin) })
              : undefined
          }
          save={
            // a saved place at that spot (My hotel's lodging pin) is that place, not a new pin
            <SaveButton
              place={placeAt(savedState, pin.coord) ?? pinPlace(pin)}
            />
          }
        />
      );
    },
  });
  const savedMarkers = useMemo(() => visibleMarkers(savedState), [savedState]);
  const addStopRef = useRef<HTMLButtonElement>(null);
  // the sheet shows DirectionsPanel, whose sticky ETA + Start row is the landscape bar
  const slimSheet =
    !savedOpen && origin !== null && mode !== "bus" && routeData !== null;

  return (
    <main
      className="fixed inset-0"
      aria-labelledby="app-title"
      style={
        { "--trip-header-height": `${tripHeaderHeight}px` } as CSSProperties
      }
      data-map-loaded={loaded}
      data-theme={style}
      data-route-points={routeData?.geometry.coordinates.length ?? 0}
      data-route-layers={routeLayers}
      data-lodging-pins={lodgingPins.length}
      data-piloting={piloting}
      data-map-ride-stops={mapRide?.stops.length ?? 0}
    >
      <h1 id="app-title" className="sr-only">
        Hakuba Valley trip planner
      </h1>
      <VillageGuide
        resorts={resorts.data ?? []}
        origin={origin}
        onShow={(p) => {
          setLayersOpen(false);
          card.dropPin(p.coord, p.name);
        }}
        onwardName={toPlace?.name ?? fromPlace?.name}
        onContinue={(place, at) => {
          if (!toPlace && fromPlace)
            edit({
              type: "destinationChosen",
              place: { ...fromPlace, kind: "place" },
            });
          edit({ type: "departureChanged" });
          edit({ type: "startSet", start: { by: "pin", pin: place } });
          edit({ type: "modeChanged", mode: "bus" });
          setShowNight(false);
          setDepartAt(at);
          setRouteSetup(true);
          setLayersOpen(false);
        }}
        onAdd={
          canAddStop
            ? (place) =>
                edit({ type: "stopAdded", place: { ...place, kind: "pin" } })
            : undefined
        }
        compact={!!origin || routeSetup || savedOpen || !!toPlace}
        hidden={
          !linkRead ||
          piloting ||
          !!card.view ||
          !!mapEndpoint ||
          savedOpen ||
          !!explorePlace
        }
        onRoute={(place, at) => {
          card.close();
          setExplorePlace(null);
          setRouteSetup(true);
          setMapEndpoint(null);
          setLayersOpen(false);
          edit({ type: "destinationChosen", place });
          setFlyTo(place.coord);
          setMeeting(at ? { at, name: place.name } : null);
        }}
      />
      <PilotScreens session={session} basis={busBasis} />
      {!pilotRoute && (
        <BottomSheet
          label="Directions"
          onHeaderResize={setTripHeaderHeight}
          header={
            <TripCard
              ref={tripHeader}
              twoBars={routeSetup || showToBox || destinationLoading}
              planRoute={
                <button
                  ref={planRouteButton}
                  type="button"
                  disabled={!linkRead}
                  className="inline-flex min-h-11 items-center justify-center gap-1 shrink-0 rounded-xl px-3 text-sm font-semibold bg-primary text-white hover:bg-blue-800"
                  onClick={() => {
                    setSavedOpen(false);
                    setExplorePlace(null);
                    setRouteSetup(true);
                    focusTripHeader();
                  }}
                >
                  <Route className="hidden sm:block" size={16} aria-hidden />{" "}
                  Plan route
                </button>
              }
              from={
                <SearchBox
                  // remounted when an action replaces the start (Directions, swap, Start here)
                  key={searchKey}
                  disabled={!linkRead}
                  autoFocus={searchKey === focusedSearchKey}
                  // the rail and ⇅ narrow this box in two bars (T78)
                  ariaLabel={
                    routeSetup || showToBox
                      ? "From · Search hotel or place"
                      : undefined
                  }
                  placeholder={
                    routeSetup || showToBox ? "From" : "Search places"
                  }
                  restoreOnBlur
                  searchIcon={!routeSetup && !showToBox}
                  // the top card reads From → To (BC-L1): never blank while there is a start
                  label={
                    explorePlace?.name ?? searchLabel ?? fromPlace?.name ?? null
                  }
                  onSelect={(place) => {
                    setMapEndpoint(null);
                    if (routeSetup || showToBox || destinationLoading) {
                      edit({
                        type: "startSet",
                        start: { by: "search", place },
                      });
                    } else {
                      setExplorePlace(place);
                    }
                    setFlyTo(place.coord);
                  }}
                  onClear={() => {
                    if (explorePlace) setExplorePlace(null);
                    else edit({ type: "startCleared" });
                  }}
                  near={viewCentre}
                />
              }
              to={
                <DestinationBox
                  to={toPlace}
                  near={viewCentre}
                  onChoose={(place) => {
                    setMapEndpoint(null);
                    edit({ type: "destinationChosen", place });
                  }}
                  onClear={clearTo}
                />
              }
              onClose={() => closeRouteSetup("cancel")}
              swap={
                <SwapButton
                  disabled={!canSwap}
                  onClick={() => edit({ type: "swapped" })}
                />
              }
              saveDestination={toPlace && <SaveButton place={toPlace} />}
              placeCard={
                explorePlace ? (
                  <PlaceCard
                    place={{
                      ...explorePlace,
                      kind: kindFromSuggestion(explorePlace.kind),
                    }}
                    onClose={() => {
                      setExplorePlace(null);
                      focusTripHeader();
                    }}
                    onBus={
                      explorePlace.kind === "stop"
                        ? () => {
                            edit({ type: "modeChanged", mode: "bus" });
                            edit({
                              type: "startSet",
                              start: { by: "search", place: explorePlace },
                            });
                            setExplorePlace(null);
                            setShowNight(false);
                          }
                        : undefined
                    }
                    onStart={() => {
                      edit({
                        type: "startSet",
                        start: { by: "search", place: explorePlace },
                      });
                      setExplorePlace(null);
                      focusTripHeader();
                    }}
                    onDirections={() => {
                      edit({
                        type: "destinationChosen",
                        place: explorePlace,
                      });
                      setExplorePlace(null);
                      setRouteSetup(true);
                      focusTripHeader();
                    }}
                  />
                ) : (
                  fromPlace &&
                  !destinationLoading && (
                    <PlaceCard
                      place={fromPlace}
                      onDirections={() => edit({ type: "directions" })}
                    />
                  )
                )
              }
              saved={
                <SavedButton
                  open={savedOpen}
                  compact={routeSetup || showToBox}
                  onClick={() => {
                    setExplorePlace(null);
                    setMapEndpoint(null);
                    setSavedFocus(null);
                    setSavedOpen((v) => !v);
                  }}
                />
              }
            />
          }
          collapseKey={destinationKey}
          revealKey={routeKey && `${routeKey}|${activeRoute}`}
          raiseKey={`${savedOpen}|${mode}|${routeSetup}`}
          // with no start it would hold only the hint on how to set one (and the stops
          // a cleared start leaves, which must stay reachable)
          hiddenOnPhone={
            origin === null &&
            !routeSetup &&
            !savedOpen &&
            filledStops.length === 0
          }
          slim={slimSheet}
        >
          {savedOpen ? (
            <SavedPanel
              focusId={savedFocus}
              canGoHere={mode !== "bus"}
              onStartFrom={(place) => {
                edit({ type: "startSet", start: { by: "saved", place } });
                setFlyTo(place.coord);
                setSavedOpen(false);
              }}
              onGoHere={(place) => {
                edit({
                  type: "pointChosen",
                  point: { coord: place.coord, name: place.name },
                });
                setSavedOpen(false);
              }}
              onClose={() => setSavedOpen(false)}
              notice={savedNotice}
            />
          ) : (
            <ModePanel
              mode={mode}
              onModeChange={(m) => edit({ type: "modeChanged", mode: m })}
              resorts={resorts.data ?? []}
              selectedResortId={selectedResortId}
              onSelectResort={chooseResort}
              hasOrigin={origin !== null}
              durations={durations}
              tripFirst={tripStops.length > 0}
              endpointTools={
                (routeSetup ||
                  (meeting?.name === toPlace?.name && !!meeting) ||
                  (mode === "bus" && canSwap)) && (
                  <>
                    {meeting && meeting.name === toPlace?.name && (
                      <p className="text-sm font-semibold text-primary">
                        Meet {meeting.at.replace("T", " · ")} JST ·{" "}
                        {meeting.name}
                      </p>
                    )}
                    {mode === "bus" && canSwap && !showNight && (
                      <button
                        type="button"
                        className="min-h-11 rounded-xl bg-sky-50 text-primary text-sm font-semibold"
                        onClick={() => {
                          edit({ type: "swapped" });
                          document.getElementById("depart-at")?.focus();
                        }}
                      >
                        Plan return
                      </button>
                    )}
                    {routeSetup &&
                      (!origin || !hasDestination || mapEndpoint) && (
                        <fieldset
                          aria-label="Pick an endpoint on the map"
                          className="m-0 flex flex-wrap gap-2 border-0 p-0"
                        >
                          {mapEndpoint ? (
                            <>
                              <output className="text-sm">
                                Choose the{" "}
                                {mapEndpoint === "from"
                                  ? "start"
                                  : "destination"}{" "}
                                on the map.
                              </output>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint(null)}
                              >
                                Cancel map selection
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint("from")}
                              >
                                Pick start on map
                              </button>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint("to")}
                              >
                                Pick destination on map
                              </button>
                            </>
                          )}
                        </fieldset>
                      )}
                  </>
                )
              }
              placeStrip={
                <TripPanel
                  stops={tripStops}
                  addStopRef={addStopRef}
                  near={viewCentre}
                  onRemoveStop={(key) => edit({ type: "stopRemoved", key })}
                  onMoveStop={(key, by) => edit({ type: "stopMoved", key, by })}
                  onFillStop={(key, place) =>
                    edit({ type: "stopFilled", key, place })
                  }
                  addDestination={
                    canAddStop && (
                      <AddDestinationButton
                        ref={addStopRef}
                        onClick={() => {
                          // the stop box lives in the trip list, which Saved replaces
                          setSavedOpen(false);
                          edit({ type: "stopAdded", place: null });
                        }}
                      />
                    )
                  }
                />
              }
              onStart={
                mode === "bus" || !pilotAvailable ? undefined : startPilot
              }
              startKind={proximity === "far" ? "preview" : "start"}
              route={routeState}
              routes={routes}
              activeRoute={activeRoute}
              onSelectRoute={setActiveRoute}
              onHighlightStep={setHighlight}
              onSelectStep={(coord) => setFlyTo(coord)}
              departAt={
                mode === "bus" && departAt
                  ? new Date(`${departAt}:00+09:00`)
                  : undefined
              }
              busPanel={
                <BusPanel
                  resorts={resorts.data ?? []}
                  result={busResults.bus}
                  onlyResortId={onlyResortId}
                  place={
                    busPlace && {
                      name: busPlace.name,
                      result: busResults.toPlace,
                      onClear: clearTo,
                    }
                  }
                  night={busResults.night}
                  showNight={showNight}
                  onShowNightChange={setShowNight}
                  freeOnly={freeOnly}
                  onFreeOnlyChange={(on) => {
                    setFreeOnly(on);
                    if (on) edit({ type: "paidBusesHidden" });
                  }}
                  departAt={departAt}
                  onDepartAtChange={(value) => {
                    if (value !== departAt) edit({ type: "departureChanged" });
                    setDepartAt(value);
                  }}
                  seasonSpan={seasonSpan}
                  selected={busChoice}
                  onSelect={(bus) => edit({ type: "busTapped", bus })}
                  // only once the walk to the stop is known: it is the first leg
                  onStart={
                    routePending || !pilotAvailable ? undefined : startBusPilot
                  }
                  startNote={busNote}
                />
              }
              // a failed ranking falls back to the plain picker: choosing a resort needs no ranking
              rankingFailed={rankingState.status === "error"}
              rankingPanel={
                rankingState.status === "error" ? undefined : (
                  <RankingPanel
                    options={rankOptions}
                    onOptionsChange={setRankOptions}
                    ranking={rankingState}
                    fetching={ranking.isFetching}
                    selectedResortId={selectedResortId}
                    onSelectResort={chooseResort}
                  />
                )
              }
            />
          )}
        </BottomSheet>
      )}
      {/* after the sheet in the DOM, so Tab reaches the search box before the map's
          ~20 markers and links (T78); it paints below everything (z-index 0) */}
      <MapView
        terrainStyle={style}
        slimSheet={slimSheet}
        weather={weather.data ?? null}
        resorts={resorts.data ?? []}
        // an open stop box is choosing again, and a resort can be tapped as the stop
        shownResortIds={placingStop ? undefined : shownResortIds}
        selectedResortId={selectedResortId}
        origin={origin}
        destination={destinationMarker}
        routes={
          pastWalk
            ? [] // at the stop or on the bus: the bus line is the route now
            : pilotRoute
              ? [pilotRoute]
              : routes
        }
        activeRoute={pilotRoute ? 0 : activeRoute}
        onSelectRoute={setActiveRoute}
        highlight={pilotRoute ? null : highlight}
        ride={mapRide}
        pilot={mapPilot}
        lodging={lodgingPins}
        busStop={busStop}
        flyTo={flyTo}
        onLoad={() => setLoaded(true)}
        onViewChange={setView}
        onPickOrigin={(coord) => {
          // the open stop box takes the click; it closes the card, as a finger's tap does
          card.close();
          if (mapEndpoint) pickEndpoint(coord);
          else edit({ type: "mapTapped", coord });
        }}
        stops={tripStops.flatMap((st) =>
          st.place ? [{ coord: st.place.coord, name: st.place.name }] : [],
        )}
        placingStop={placingStop || mapEndpoint !== null}
        card={card.onMap}
        onDropPin={mapEndpoint ? pickEndpoint : card.dropPin}
        onMapTap={() => {
          card.close();
          setLayersOpen(false);
        }}
        onSelectSkiLine={card.selectLine}
        routeFilter={routeFilter}
        showBusLines={showBusLines}
        onSelectBusStop={card.selectBusStop}
        onSelectCam={card.openCam}
        showCams={showCams}
        showSkiLines={showSkiLines}
        show3D={show3D}
        onSelectResort={(id) => edit({ type: "resortTapped", id })}
        saved={savedMarkers}
        onSelectSaved={(id) => edit({ type: "savedTapped", id })}
      />
      {importCode && (
        <ImportDialog
          code={importCode}
          onDone={(added) => {
            // the URL mirror above already dropped the fragment, so a reload won't ask again
            setImportCode(null);
            if (added) {
              setSavedNotice(added);
              setSavedOpen(true);
            }
          }}
        />
      )}
      {!piloting && (
        // only the buttons take pointers: the column's box (gaps, and the room beside the
        // narrower buttons) is map, which a touch there should pan or long-press
        // below 760 px of height the column reached the raised credits (the ⓘ sat under 3D
        // at 375×667 once 3D joined it, #208): a row under the trip header, wrapping at 320
        // under the trip header and sheet (z-10), so their suggestion lists cover the row
        <div
          data-map-controls
          className="pointer-events-none fixed top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] [&>*]:pointer-events-auto right-[max(0.625rem,var(--safe-right))] z-[5] flex flex-col items-end gap-2 max-md:[@media(max-height:479px)]:right-[calc(3.5rem+var(--safe-right))] max-md:[@media(max-height:759px)]:flex-row max-md:[@media(max-height:759px)]:items-center max-md:[@media(max-height:759px)]:flex-wrap max-md:[@media(max-height:759px)]:justify-end max-md:[@media(max-height:759px)]:max-w-[calc(100vw-1.25rem)] max-md:[@media(max-height:759px)]:[&>*]:shrink-0 md:top-4 md:right-4"
          style={
            { "--trip-header-height": `${tripHeaderHeight}px` } as CSSProperties
          }
        >
          <div
            className="surface pointer-events-none! grid size-11 place-items-center rounded-full"
            data-rider-badge=""
          >
            <Hero pose="idle" alt="Rider avatar" scale={1.5} />
          </div>
          <div className="relative">
            <button
              type="button"
              className="surface grid size-11 place-items-center rounded-full text-slate-800"
              aria-label="Map layers"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen(!layersOpen)}
            >
              {showBusLines && routeFilter ? (
                <span className="font-bold text-sm text-primary">
                  {routeFilter.toUpperCase()}
                </span>
              ) : (
                <Layers size={21} aria-hidden />
              )}
              {(showBusLines || showCams || showSkiLines || show3D) && (
                <span className="absolute top-0 right-0 size-3 rounded-full bg-primary ring-2 ring-white" />
              )}
            </button>
            {layersOpen && (
              <fieldset className="surface absolute top-0 right-13 max-md:[@media(max-height:759px)]:top-12 max-md:[@media(max-height:759px)]:-right-13 grid w-60 grid-cols-2 gap-1 rounded-2xl p-3 text-sm max-h-[48dvh] overflow-auto">
                <legend className="sr-only">Map layers</legend>
                {[
                  {
                    label: "Bus lines",
                    Icon: BusFront,
                    active: showBusLines,
                    run: () => {
                      if (showBusLines && card.isBusStop) card.close();
                      setShowBusLines(!showBusLines);
                    },
                  },
                  {
                    label: "Lift lines",
                    Icon: CableCar,
                    active: showSkiLines,
                    run: () => setShowSkiLines(!showSkiLines),
                  },
                  {
                    label: "Cams",
                    Icon: Video,
                    active: showCams,
                    run: () => setShowCams(!showCams),
                  },
                  {
                    label: "3D",
                    Icon: Mountain,
                    active: show3D,
                    run: () => setShow3D(!show3D),
                  },
                ].map(({ label, active, run, Icon }) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={active}
                    data-3d-toggle={label === "3D" || undefined}
                    onClick={run}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-xl bg-slate-100 font-medium aria-pressed:bg-primary aria-pressed:text-white"
                  >
                    <Icon size={16} aria-hidden />
                    {label}
                  </button>
                ))}
                {showBusLines && (
                  <label className="col-span-2 text-xs font-semibold mt-1">
                    Shuttle route
                    <select
                      className="block w-full rounded-lg border px-2 text-sm min-h-11"
                      value={routeFilter}
                      onChange={(e) => setRouteFilter(e.target.value)}
                    >
                      <option value="">All routes</option>
                      {routeIds.map((id) => (
                        <option key={id} value={id}>
                          {id.toUpperCase()}
                        </option>
                      ))}
                    </select>
                    {routeFilter && (
                      <span className="text-muted-foreground font-normal">
                        All stop pins remain visible.
                      </span>
                    )}
                  </label>
                )}
                <div className="col-span-2 mt-2 flex rounded-xl bg-slate-100 p-1">
                  {["Alpine", "Relief", "Sport"].map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={style === t}
                      onClick={() => setStyle(t)}
                      className="min-h-11 flex-1 rounded-lg text-xs font-semibold aria-pressed:bg-white aria-pressed:text-primary"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          <button
            type="button"
            aria-label="Use my location"
            disabled={locating}
            onClick={locateMe}
            className="flex size-11 items-center justify-center rounded-full border border-border bg-card/95 text-card-foreground shadow-md backdrop-blur-sm transition-colors hover:bg-card disabled:opacity-60"
          >
            <LocateFixed aria-hidden="true" className="size-4" />
          </button>
          {locateError && (
            <output className="max-w-44 rounded-lg border bg-card/95 px-2.5 py-1 text-right text-xs text-destructive shadow-md">
              {locateError}
            </output>
          )}
        </div>
      )}
      {card.view}
      <StampMoment />
    </main>
  );
}
