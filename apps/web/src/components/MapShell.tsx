"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronLeft, Route, Search } from "lucide-react";
import dynamic from "next/dynamic";
import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AgentActivityHud } from "@/components/AgentActivityHud";
import { BottomSheet } from "@/components/BottomSheet";
import { BusPanel } from "@/components/BusPanel";
import { GoogleMapsLinks } from "@/components/GoogleMapsLinks";
import { heroPose } from "@/components/HeroMarker";
import { HotelButton } from "@/components/HotelButton";
import { ImportDialog } from "@/components/ImportDialog";
import {
  MapControls,
  type MapLayers,
  useLayersMenu,
} from "@/components/MapControls";
import { ModePanel } from "@/components/ModePanel";
import { OfflineBanner } from "@/components/OfflineBanner";
import { PilotScreens } from "@/components/PilotScreens";
import { PinCard } from "@/components/PinCard";
import { PlaceCard } from "@/components/PlaceCard";
import { ProjectionLegend } from "@/components/ProjectionLegend";
import { RankingPanel } from "@/components/RankingPanel";
import {
  HAKUBA_STATION,
  isNearHakuba,
  RightNowHome,
} from "@/components/RightNowHome";
import { SaveButton } from "@/components/SaveButton";
import { SavedPanel } from "@/components/SavedPanel";
import { CategoryChips, SearchBox } from "@/components/SearchBox";
import { ShareCard } from "@/components/ShareCard";
import { StampMoment } from "@/components/StampMoment";
import { StartOffers } from "@/components/StartOffers";
import { TableNow } from "@/components/TableNow";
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
  type Coord,
  japanResortsQuery,
  resortsQuery,
  type SearchCategory,
  type Suggestion,
  skiDaysQuery,
  weatherQuery,
  withoutOldStatus,
} from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { markStarted } from "@/lib/boot-watchdog";
import { useI18n } from "@/lib/i18n";
import { hasTerrain, JAPAN_PREFIX, japanIdOf } from "@/lib/japan";
import { HAKUBA_VIEW, showsValley } from "@/lib/map-config";
import { quietPosition } from "@/lib/nav/proximity";
import { usePilotMap } from "@/lib/nav/use-pilot-map";
import { usePilotSession } from "@/lib/nav/use-pilot-session";
import { shownName, startName } from "@/lib/place-name";
import {
  firstSunnyHour,
  JAPAN_PROJECTIONS,
  PROJECTIONS,
  type Projection,
} from "@/lib/projection";
import { useRegion } from "@/lib/region";
import {
  findPlace,
  hotelOf,
  isLodgingId,
  kindFromSuggestion,
  placeAt,
  useSaved,
  visibleMarkers,
} from "@/lib/saved-places";
import { lastTurn, snowAhead } from "@/lib/snow-ahead";
import { useResortSnow } from "@/lib/snow-contract";
import { isStale } from "@/lib/snow-source";
import { setTableLook, useTableLook } from "@/lib/table";
import { sunNow } from "@/lib/table-light/now";
import { shownTrip } from "@/lib/trip-places";
import { DEFAULT_RANK, type MapMode, type RankOptions } from "@/lib/url-state";
import { useBusTrip } from "@/lib/use-bus-trip";
import { useJapan } from "@/lib/use-japan";
import { useJapanTable } from "@/lib/use-japan-table";
import { useLodging, useRanking } from "@/lib/use-lists";
import { useMapCard } from "@/lib/use-map-card";
import { useNow } from "@/lib/use-now";
import {
  useModeDurations,
  useNearestEntrance,
  useRoutes,
} from "@/lib/use-routes";
import {
  originIdOf,
  pinPlace,
  selectedResortOf,
  type TripEvent,
  useTrip,
} from "@/lib/use-trip";
import { useViewUrl } from "@/lib/use-view-url";
import { createMapShellController, useWebMcp } from "@/lib/webmcp";

/** Whose forecast says what the sky does in the chosen hour: the valley's largest. */
const SUN_RESORT = "happo-one";
/** The flat map's middle this far from the valley's is somewhere else; ~45 km. */
const AWAY_DEG = 0.45;
const NO_PINS: ReturnType<typeof useLodging> = [];
/** Until a sheet that was asked for stands still: BottomSheet's transition, 200 ms. */
const PANEL_MOVES_MS = 260;

// MapLibre needs WebGL and `window`, so the map is rendered in the browser only.
const MapView = dynamic(() => import("./MapView"), { ssr: false });

export function MapShell() {
  const { locale, t } = useI18n();
  useEffect(markStarted, []);
  const [loaded, setLoaded] = useState(false);
  const [tiles, setTiles] = useState(false);
  const [noGraphics, setNoGraphics] = useState(false);
  const [routeSetup, setRouteSetup] = useState(false);
  const [tablePicks, setTablePicks] = useState(0);
  const [explorePlace, setExplorePlace] = useState<Suggestion | null>(null);
  const [searchCategory, setSearchCategory] = useState<SearchCategory | null>(
    null,
  );
  const [mapEndpoint, setMapEndpoint] = useState<"from" | "to" | null>(null);
  const [homeGeo, setHomeGeo] = useState<Coord | null>(null);
  const planRouteButton = useRef<HTMLButtonElement>(null);
  const tripHeader = useRef<HTMLDivElement>(null);
  function focusTripHeader() {
    const from = document.activeElement;
    requestAnimationFrame(() => {
      // a slow device draws that frame late: whoever is in a box by then stays in it
      const at = document.activeElement;
      if (
        at !== from &&
        (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement)
      )
        return;
      tripHeader.current?.focus();
    });
  }
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  useEffect(() => {
    // Keep the station fallback unless permission was already granted.
    let live = true;
    void quietPosition().then((at) => {
      if (live && at && isNearHakuba(at))
        setHomeGeo((current) => current ?? at);
    });
    return () => {
      live = false;
    };
  }, []);
  function locateMe() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocateError(t.locationUnavailable);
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
        if (isNearHakuba(coord)) setHomeGeo(coord);
        edit({
          type: "startSet",
          start: { by: "pin", pin: { coord, name: t.yourLocation } },
        });
        setFlyTo(coord);
      },
      () => {
        setLocating(false);
        setLocateError(t.locationError);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }
  function closeRouteSetup(reason: "back" | "cancel") {
    setRouteSetup(false);
    setMapEndpoint(null);
    if (reason === "cancel") edit({ type: "tripCancelled" });
    // out of the trip is the table as the app opens (T9), framed anew for its panel later; a
    // map with panels keeps them
    handMoved.current = false;
    setFolded(true);
    requestAnimationFrame(() => {
      (
        panelsBack.current ??
        planRouteButton.current ??
        tripHeader.current
      )?.focus();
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
  const seeJapanToken = useRef(0);
  useEffect(() => {
    if (!savedOpen) {
      seeJapanToken.current++;
      setSavedNotice(null);
    }
  }, [savedOpen]);
  useEffect(
    () => () => {
      seeJapanToken.current++;
    },
    [],
  );
  const [flyTo, setFlyTo] = useState<Coord | null>(null);
  const [view, setView] = useState<{ bbox: Bbox; zoom: number } | null>(null);
  const [rankOptions, setRankOptions] = useState<RankOptions>(DEFAULT_RANK);
  // table or field: picked by hand, or null to follow the trip (SPEC-hakuba-table T4)
  const [pickedView, setPickedView] = useState<MapMode | null>(null);
  const tableLook = useTableLook();
  // what is thrown onto the table, one at a time (T3)
  const [projection, setProjection] = useState<Projection | null>(null);
  const [pickedSnowDay, setSnowDay] = useState<string | null>(null);
  const [pickedHour, setPickedHour] = useState<number | null>(null);
  const resorts = useQuery(resortsQuery);
  // the resort the table is close up on (SPEC-hakuba-table T4)
  const [area, setArea] = useState<string | null>(null);
  const [valleyAsked, setValleyAsked] = useState(0);
  // the resort outside the valley whose card is open (SPEC-japan-resorts)
  const [japanOpen, setJapanOpen] = useState<string | null>(null);
  // the one whose block is on the 3D table
  const [japanArea, setJapanArea] = useState<string | null>(null);
  const [japanAsked, setJapanAsked] = useState(0);
  const linkRead = useViewUrl({
    japan: japanOpen ?? japanArea,
    setJapan: (id) => {
      setJapanOpen(id);
      if (id) card.openJapan(id);
    },
    // said outright: a link with a resort elsewhere opens on the flat map
    view: japanArea ? "table" : pickedView,
    setView: setPickedView,
    area,
    setArea: (id) => {
      setArea(id);
      if (id) card.openResort(id);
    },
    trip,
    rankOptions,
    setRankOptions,
    setImportCode,
  });

  const weather = useQuery(weatherQuery);
  const now = useNow(60_000);
  const weatherAt = weather.data?.asOf ?? null;
  const weatherOld = isStale(weatherAt, now);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again when it grows old, not each minute
  const weatherShown = useMemo(
    () => withoutOldStatus(weather.data, now),
    [weather.data, weatherOld],
  );
  const { byResort: snowByResort, waiting: snowWaiting } = useResortSnow();
  const lodgingPins = useLodging(view);
  const { ranking, rankingState } = useRanking(mode, origin, rankOptions);

  const chosenResortId = trip.point === null ? selectedResortOf(trip) : null;
  const nearest = useNearestEntrance(
    origin,
    resorts.data?.find((r) => r.id === chosenResortId),
  );

  const queryClient = useQueryClient();
  const savedState = useSaved();
  // Night bus: the shown trip reads it (night buses draw no trip), then the bus answers
  const [showNight, setShowNight] = useState(false);
  const [meeting, setMeeting] = useState<{ at: string; name: string } | null>(
    null,
  );
  const menu = useLayersMenu();
  const [layers, setLayers] = useState<MapLayers>({
    style: "Alpine",
    bus: false,
    routeFilter: "",
    lifts: true,
    cams: false,
    hotels: true,
  });
  const changeLayers = (change: Partial<MapLayers>) => {
    if (change.bus === false && card.isBusStop) card.close();
    setLayers((now) => ({ ...now, ...change }));
  };
  const [tripHeaderHeight, setTripHeaderHeight] = useState(56);
  const {
    selectedResortId,
    routeMode,
    target,
    sharedTarget,
    targetWaiting,
    destinationMarker,
    busPlace,
    busChoice,
    busStop,
    onlyResortId,
    busEnd,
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
  } = shownTrip(trip, { resorts, nearest, savedState, showNight });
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
    busEnd,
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
  } = useRoutes({
    mode,
    routeMode,
    origin,
    target,
    targetWaiting,
    viaStops,
  });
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
  // nowhere to go is the whole valley on the table again, also with a start
  const removeDestination = () => {
    clearTo();
    // From alone is one bar and its card again (SPEC-web-app v1.13 rule 4), also when the two
    // boxes came from Plan route. With no start the trip is still being planned
    if (!origin) return;
    setRouteSetup(false);
    setMapEndpoint(null);
    focusTripHeader();
  };
  const clearTo = () => {
    edit({ type: "destinationCleared" });
    card.close();
    frameValley();
  };
  function pickEndpoint(
    coord: Coord,
    name: string | null = null,
    id: string | null = null,
  ) {
    if (mapEndpoint === "from") {
      edit({
        type: "startSet",
        start: { by: "pin", pin: { coord, name, id } },
      });
    } else if (mapEndpoint === "to") {
      edit({
        type: "destinationChosen",
        place: { ...pinPlace({ coord, name, id }), kind: "place" },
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
      // with a start the app filled in, back to before the trip, not to half of it
      else if (trip.startFilled && filledStops.length === 0)
        closeRouteSetup("cancel");
      else clearTo();
    },
  );
  useBackToClose(mapEndpoint !== null && !pickingFirstDestination, () =>
    setMapEndpoint(null),
  );
  useBackToClose(savedOpen, () => setSavedOpen(false));
  useBackToClose(piloting, session.exitPilot);
  // table or field: planning is on the table, a chosen place or a trip on the field
  const noStart = origin === null && !routeSetup && filledStops.length === 0;
  const planning = noStart && !showToBox && !hasDestination;
  const mapView: MapMode = piloting
    ? "field"
    : (pickedView ?? (planning ? "table" : "field"));
  // an old phone, or one whose owner said so, gets the flat map in both
  const in3D =
    mapView === "table" && (tableLook === "auto" || tableLook === "full");
  const japan = useJapan({
    on: linkRead && !in3D,
    view,
    opened: japanOpen,
    onTable: in3D ? japanArea : null,
    locale,
  });
  /** the resort elsewhere whose block couldn't be loaded for the table */
  const [noTable, setNoTable] = useState<string | null>(null);
  // its card has said so: the reason goes with that card
  const [toldNoTable, setToldNoTable] = useState(false);
  const showJapanTable = () => {
    setNoTable(null);
    if (tableLook === "slow" || tableLook === "flat") setTableLook("full");
    setPickedView(planning ? null : "table");
    setFolded(planning);
  };
  const card = useMapCard({
    mode: `${mapView}/${in3D}`,
    japan,
    resorts: resorts.data,
    weather: weatherShown,
    snowByResort,
    piloting,
    onJapanTable: in3D ? undefined : showJapanTable,
    whyNoTable: (id) =>
      in3D
        ? null
        : noTable === id
          ? "failed"
          : mapView === "table" && tableLook === "slow"
            ? "slow"
            : null,
    onResortDirections: (id) => {
      // its page may stand over the same resort's search result
      setExplorePlace(null);
      // the start the home panel counts from: where the user is, else My hotel, which the
      // edit fills in itself; else they are asked. So are they once they cleared the start
      const filled =
        (homeGeo || hotel) && !hasDestination && !filledStops.length;
      edit({
        type: "resortChosen",
        id,
        from: homeGeo ? homeStart : undefined,
      });
      if (!origin && !filled) setRouteSetup(true);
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
          start: {
            by: "pin",
            pin: {
              coord: stop.coord,
              name: stop.name,
              nameJa: stop.nameJa,
              id: stop.stopId,
            },
          },
        });
      else
        edit({
          type: "destinationChosen",
          place: {
            id: stop.stopId,
            kind: "stop",
            coord: stop.coord,
            name: stop.name,
            nameJa: stop.nameJa,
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
          origin={origin}
          resorts={resorts.data}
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
            <>
              <SaveButton
                place={placeAt(savedState, pin.coord) ?? pinPlace(pin)}
              />
              <HotelButton
                place={placeAt(savedState, pin.coord) ?? pinPlace(pin)}
              />
            </>
          }
          mapsLinks={
            isLodgingId(pin.id) && <GoogleMapsLinks coord={pin.coord} />
          }
        />
      );
    },
  });
  // the search panel's resort line opens that resort's page, which takes the focus; the line
  // is not there while a phone's card is open, and has the focus back when it closes
  const openedFrom = useRef<string | null>(null);
  const openFromLine = (id: string) => {
    openedFrom.current = "[data-place-card-resort]";
    card.openResort(id, true);
  };
  /** What a searched or start place that is a resort says of it, found by id or by name. */
  const resortLine = (id: string, name: string | null) => {
    const resort =
      resorts.data?.find(
        (r) =>
          r.id === id ||
          (name &&
            (r.name.en.toLowerCase() === name.toLowerCase() ||
              r.name.ja === name)),
      ) ?? null;
    return {
      resort,
      snow: (resort && snowByResort.get(resort.id)) ?? null,
      isOpen:
        weatherShown?.resorts.findLast((w) => w.resortId === resort?.id)
          ?.isOpen ?? null,
      onDetails: () => resort && openFromLine(resort.id),
    };
  };
  const startFromExplored = (place: Suggestion) => {
    edit({ type: "startSet", start: { by: "search", place } });
    setExplorePlace(null);
  };
  // the Right-now home's start: where the user is, else My hotel, else the station
  const hotel = hotelOf(savedState);
  const homeStart = homeGeo
    ? { coord: homeGeo, name: t.yourLocation }
    : hotel
      ? {
          id: hotel.id,
          coord: hotel.coord,
          name: hotel.name,
          nameJa: hotel.nameJa,
        }
      : {
          id: HAKUBA_STATION.id,
          coord: HAKUBA_STATION.coord,
          name: HAKUBA_STATION.name,
          nameJa: HAKUBA_STATION.nameJa,
        };
  const busFromHome = () => {
    edit({ type: "startSet", start: { by: "pin", pin: homeStart } });
    edit({ type: "modeChanged", mode: "bus" });
  };
  const savedMarkers = useMemo(() => visibleMarkers(savedState), [savedState]);
  const addStopRef = useRef<HTMLButtonElement>(null);
  // the sheet shows DirectionsPanel, whose sticky ETA + Start row is the landscape bar
  const slimSheet =
    !savedOpen && origin !== null && mode !== "bus" && routeData !== null;

  const atHome = !savedOpen && noStart && !showToBox;
  // phones (v1.38): what is open below needs the room, so the top gives up what can wait
  const cardOpen = card.view !== null;
  useEffect(() => {
    const from = openedFrom.current;
    if (cardOpen || !from) return;
    openedFrom.current = null;
    document.querySelector<HTMLElement>(from)?.focus({ preventScroll: true });
  }, [cardOpen]);
  const quietTop = !atHome || cardOpen || explorePlace !== null;
  // From and To show no chips: a category picked before would filter From out of sight
  const twoBoxes = routeSetup || showToBox;
  useEffect(() => {
    if (twoBoxes) setSearchCategory(null);
  }, [twoBoxes]);
  // plan on the table; a chosen place or a trip is for the field. A pick by hand holds
  // until the next such change
  // (hasDestination, so that a linked resort counts before the resorts have loaded)
  const stage = planning ? "plan" : hasDestination ? "trip" : "start";
  const [lastStage, setLastStage] = useState<typeof stage | null>(null);
  if (linkRead && lastStage !== stage) {
    setLastStage(stage);
    // a removed destination leaves the field, though its start stays
    if (lastStage !== null)
      setPickedView(lastStage === "trip" && stage === "start" ? "table" : null);
  }
  // a resort's card, however it was opened, takes the table to that resort, and it stays
  // there when the card closes; leaving the table or choosing where to go leaves it too
  const known = (id: string | null) =>
    resorts.data?.find((r) => r.id === id)?.id ?? null;
  const cardResort = card.onMap?.kind === "resort" ? card.onMap.id : null;
  const cardJapan = card.onMap?.kind === "japan" ? card.onMap.id : null;
  const wantedArea =
    mapView !== "table" || hasDestination || filledStops.length > 0 || cardJapan
      ? null
      : (known(cardResort) ?? (resorts.data ? known(area) : area));
  if (linkRead && wantedArea !== area) setArea(wantedArea);
  const region = useRegion(resorts.data?.find((r) => r.id === area));
  // one resort elsewhere the same way, until its card is another resort's
  // an indoor slope has no block: it is on the flat map only
  const noBlock = (id: string | null) =>
    japan.resorts?.some((r) => r.id === id && !hasTerrain(r)) ?? false;
  const knownJapan = (id: string | null) =>
    // a link may name one that isn't there
    japan.resorts?.some((r) => r.id === id) === false ? null : id;
  const wantedJapan = in3D
    ? (cardJapan ??
      // the valley's own things are on the valley's block
      (cardResort || explorePlace || hasDestination
        ? null
        : knownJapan(japanArea)))
    : null;
  // no card takes another's place
  const sayNoTable = (id: string) => {
    if (card.onMap) return;
    setSavedOpen(false);
    card.openJapan(id);
  };
  if (linkRead && wantedJapan !== japanArea) {
    // the device turned out too slow for the table: the card says so, also if it was closed
    if (japanArea && mapView === "table" && tableLook === "slow")
      sayNoTable(japanArea);
    setJapanArea(wantedJapan);
  }
  const { table: japanTable, failed: noGround } = useJapanTable({
    id: japanArea,
    resorts: japan.resorts,
    snow: japan.snow.data,
    lines: japan.lines,
    linesWaiting: japan.linesWaiting,
    locale,
  });
  const toFlatMap = () => setPickedView(planning ? "field" : null);
  // no file, or no line to load it on: its card says so
  if (japanArea && noGround) {
    toFlatMap();
    setNoTable(japanArea);
    setToldNoTable(false);
    sayNoTable(japanArea);
  } else if (noTable) {
    const open = cardJapan === noTable;
    // it did open since, or the card that said it is gone
    if (japanTable?.id === noTable || (toldNoTable && !open)) setNoTable(null);
    else if (open && !toldNoTable) setToldNoTable(true);
  }
  // also when a slow device has the flat map in the table's place: the link says which it is
  if (mapView === "table" && noBlock(cardJapan)) toFlatMap();
  const leaveJapan = () => {
    toFlatMap();
    // where it is on the flat map: its card frames it
    if (japanArea) card.openJapan(japanArea, true);
    setJapanArea(null);
  };
  useBackToClose(japanArea !== null, leaveJapan);
  const closeUp = area !== null || japanArea !== null;
  const leaveArea = () => {
    setArea(null);
    frameValley();
    card.close();
    // back to the resort's label, once its card has closed
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-resort-marker="${area}"]`)
        ?.focus({ preventScroll: true }),
    );
  };
  useBackToClose(area !== null, leaveArea);
  if (linkRead && cardJapan !== japanOpen) setJapanOpen(cardJapan);

  // this hour on the table (T7): where the sun is, and the weather unless it is old
  const skiDays = useQuery({ ...skiDaysQuery, enabled: in3D });
  const forecast =
    skiDays.data?.find((d) => d.resortId === SUN_RESORT) ?? skiDays.data?.[0];
  // an answer kept offline from before the API sent the sun has none
  const valleyHours = (forecast?.hours ?? []).filter((h) => h.sun);
  // on another resort's table everything is that resort's (SPEC-japan-resorts "In 3D")
  const hours = japanArea ? (japanTable?.hours ?? []) : valleyHours;
  const dayList = japanArea ? japanTable?.days : skiDays.data;
  const thrown = japanArea && projection === "buses" ? null : projection;
  const hour = Math.min(pickedHour ?? firstSunnyHour(hours), hours.length - 1);
  const turn = now.getTime() > 0 ? lastTurn(dayList ?? [], now) : null;
  const snowDays = useMemo(
    () => (turn === null ? [] : snowAhead(dayList ?? [], new Date(turn))),
    [dayList, turn],
  );
  // a day that ends while the page is open goes, and the past 24 hours come back
  const snowDay = snowDays.find((d) => d.date === pickedSnowDay) ?? null;
  const airNow = useMemo(
    () => (weatherOld ? [] : (weather.data?.resorts ?? [])),
    [weatherOld, weather.data],
  );
  const sun = in3D ? sunNow(valleyHours, now) : null;

  // the model has the whole screen while the panels are folded away (T7), as they are when the
  // app opens (T9); any other work unfolds them for good
  const [folded, setFolded] = useState(true);
  const [todayAsked, setTodayAsked] = useState(0);
  const mayFold =
    in3D &&
    linkRead &&
    planning &&
    atHome &&
    !explorePlace &&
    !mapEndpoint &&
    !twoBoxes;
  if (folded && linkRead && !mayFold) setFolded(false);
  // until the link is read, too: panels shown for a moment would only slide away again
  const immersed = folded && (mayFold || !linkRead);
  // at home on the table everything over it is the table's own dark glass
  const glass = immersed || (in3D && atHome && !explorePlace);
  // a camera of the hand's own stays where it is
  const handMoved = useRef(false);
  const frameValley = () => {
    handMoved.current = false;
    setValleyAsked((n) => n + 1);
  };
  // the table gave way to the flat map (a slow device, or its button): the whole valley again,
  // framed for that map, as a reload would show it
  const valleyOnTable = useRef(false);
  const gaveWay = mapView === "table" && !in3D;
  const atValley =
    planning && atHome && !closeUp && !card.view && !explorePlace;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the change of map asks
  useEffect(() => {
    if (gaveWay && valleyOnTable.current && atValley && !handMoved.current)
      frameValley();
    // not before the link is read: until then every device has the server's table
    valleyOnTable.current = in3D && linkRead;
  }, [gaveWay, in3D, linkRead]);
  const panelsBack = useRef<HTMLButtonElement>(null);
  const heldFocus = useRef(false);
  // a view asked for once the panel is up, unless the hand, a resort or the field comes first
  const framing = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of either ends the wait
  useEffect(() => () => window.clearTimeout(framing.current), [area, in3D]);
  const foldAway = () => {
    window.clearTimeout(framing.current);
    // asked now: some of it is gone, not hidden, once folded
    heldFocus.current ||=
      document.activeElement?.closest("[data-sheet], [data-guide-button]") !=
      null;
    setFolded(true);
  };
  /** From the list or the search: looked at on the table, not under the panel. */
  const openOnTable = (id: string) => {
    foldAway();
    openedFrom.current = "[data-region-back]";
    card.openResort(id, true);
  };
  const fold = () => {
    foldAway();
    menu.setOpen(false);
    if (!closeUp && !handMoved.current) frameValley();
  };
  const unfold = () => {
    setFolded(false);
    setTodayAsked((n) => n + 1);
    // once the panel is up, for the room it leaves
    if (!closeUp && !handMoved.current)
      framing.current = window.setTimeout(() => {
        if (!handMoved.current) frameValley();
      }, PANEL_MOVES_MS);
    menu.button.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!immersed) return;
    // what is folded away can't hold the focus
    if (heldFocus.current) panelsBack.current?.focus({ preventScroll: true });
    heldFocus.current = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || cardUp.current) return;
      unfoldRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [immersed]);
  const unfoldRef = useRef(unfold);
  unfoldRef.current = unfold;
  // Escape is first for what is open over the model
  const cardUp = useRef(false);
  cardUp.current = card.view !== null;

  // the whole valley is no place looked at: search from the village
  const near = (in3D ? atHome && !area : view && showsValley(view.bbox))
    ? { lat: HAKUBA_VIEW.latitude, lng: HAKUBA_VIEW.longitude }
    : viewCentre;

  // the legend says what the numbers are (new snow is an estimate): under a card it is gone,
  // and so are they
  const legend =
    in3D &&
    (!japanArea || japanTable) &&
    !card.view &&
    !savedOpen &&
    !explorePlace
      ? thrown
      : null;
  const line =
    in3D &&
    linkRead &&
    planning &&
    atHome &&
    !explorePlace &&
    !card.view &&
    // another resort's table is all there is to see: its line is its own
    (!closeUp || japanTable !== null);

  const switchView = () => {
    if (!in3D && cardJapan && !noBlock(cardJapan)) return showJapanTable();
    const next = in3D ? "field" : "table";
    // asking for the table on a device that was given the flat map
    if (!in3D && (tableLook === "slow" || tableLook === "flat"))
      setTableLook("full");
    setPickedView(next === (planning ? "table" : "field") ? null : next);
    menu.setOpen(false);
    // asked for, the model gets the whole screen
    setFolded(next === "table" && planning && atHome);
    handMoved.current = false;
    if (next === "table") {
      card.close();
      setArea(null);
      frameValley();
    }
  };
  /** Its card; on the table with its own block. */
  const openJapan = (id: string) => {
    setExplorePlace(null);
    if (in3D && !noBlock(id)) {
      foldAway();
      openedFrom.current = "[data-region-back]";
    }
    card.openJapan(id, true);
  };
  // the middle of the flat map is elsewhere, or it shows more of Japan than the valley
  const awayFromHakuba = in3D
    ? japanArea !== null
    : japan.far ||
      (viewCentre !== null &&
        Math.hypot(
          viewCentre.lat - HAKUBA_VIEW.latitude,
          viewCentre.lng - HAKUBA_VIEW.longitude,
        ) > AWAY_DEG);
  const japanFrame = useRef(0);
  useEffect(() => () => window.clearTimeout(japanFrame.current), []);
  const switchJapan = () => {
    card.close();
    menu.setOpen(false);
    if (awayFromHakuba) {
      setJapanArea(null);
      return frameValley();
    }
    setArea(null);
    setPickedView(planning ? "field" : null);
    // off the table the panels come up first, for the room they leave
    window.clearTimeout(japanFrame.current);
    japanFrame.current = window.setTimeout(
      () => setJapanAsked((n) => n + 1),
      in3D ? PANEL_MOVES_MS : 0,
    );
  };
  const webMcpController = useMemo(
    () => createMapShellController(() => webMcpHandlesRef.current),
    [],
  );
  const webMcpHandlesRef = useRef<
    Parameters<typeof createMapShellController>[0] extends () => infer H
      ? H
      : never
  >(null as never);
  webMcpHandlesRef.current = {
    origin,
    originName,
    originId: originIdOf(trip),
    mode,
    selectedResortId,
    japanResortId: japanOpen ?? japanArea,
    destinationPoint: trip.point
      ? {
          coord: trip.point.coord,
          name: trip.point.name,
          id: trip.point.id ?? null,
        }
      : null,
    rankOptions,
    mapView,
    pickedView,
    area,
    projection,
    layers,
    departAt,
    freeOnly,
    resorts: resorts.data ?? [],
    edit,
    setRankOptions,
    setPickedView,
    setArea,
    setJapanArea,
    setJapanOpen,
    setProjection,
    changeLayers,
    setDepartAt,
    setFreeOnly,
    setFlyTo,
    setExplorePlace,
    setSavedOpen,
    setRouteSetup,
    setShowNight,
    setFolded,
    openResortCard: (id) => card.openResort(id, true),
    openJapanCard: (id) => card.openJapan(id, true),
    dropPin: (coord, name, id) => card.dropPin(coord, name, id),
    closeCard: () => card.close(),
    frameValley,
  };
  useWebMcp({ ...webMcpController, enabled: linkRead });

  const headerRoom = `${immersed ? 0 : tripHeaderHeight}px`;
  return (
    <main
      className="fixed inset-0"
      aria-labelledby="app-title"
      style={{ "--trip-header-height": headerRoom } as CSSProperties}
      data-map-loaded={loaded}
      data-map-tiles={tiles}
      data-theme={layers.style}
      data-map-view={in3D ? "table" : "field"}
      data-map-mode={mapView}
      data-table-look={tableLook}
      data-projection={(in3D && thrown) || undefined}
      data-route-points={routeData?.geometry.coordinates.length ?? 0}
      data-route-layers={routeLayers}
      data-lodging-pins={lodgingPins.length}
      data-immersed={immersed || undefined}
      data-glass={glass || undefined}
      data-piloting={piloting}
      data-map-ride-stops={mapRide?.stops.length ?? 0}
    >
      <h1 id="app-title" className="sr-only">
        {t.appTitle}
      </h1>
      <PilotScreens session={session} basis={busBasis} />
      {!pilotRoute && (
        <BottomSheet
          label={t.directions}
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
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 shrink-0 rounded-xl px-3 text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => {
                    setSavedOpen(false);
                    setExplorePlace(null);
                    setRouteSetup(true);
                    edit({ type: "planOpened" });
                    focusTripHeader();
                  }}
                >
                  {/* the icon alone while someone types: the search box needs the room */}
                  <Route
                    className="hidden sm:block group-has-[[role=combobox]:focus]/bar:block"
                    size={16}
                    aria-hidden
                  />
                  <span className="group-has-[[role=combobox]:focus]/bar:sr-only">
                    {t.planRoute}
                  </span>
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
                      ? t.searchFromAria
                      : t.searchPlacesAria
                  }
                  placeholder={
                    routeSetup || showToBox ? t.searchFrom : t.searchPlaces
                  }
                  clearLabel={
                    explorePlace ? t.closeSelectedPlace : t.clearStart
                  }
                  restoreOnBlur
                  wrapWhileEditing={routeSetup || showToBox}
                  searchIcon={!routeSetup && !showToBox}
                  categoriesInPanel={
                    quietTop && !routeSetup && !showToBox && !destinationLoading
                  }
                  category={searchCategory}
                  onCategoryChange={setSearchCategory}
                  // to look at, not to start from: trips are the valley's
                  japan={!twoBoxes && !destinationLoading}
                  // the top card reads From → To (BC-L1): never blank while there is a start
                  label={
                    explorePlace
                      ? shownName(explorePlace, locale, t)
                      : startName(searchLabel, fromPlace, locale, t)
                  }
                  // a resort opened on the table leaves the box as it was, without its name
                  labelId={explorePlace?.id ?? `table-pick-${tablePicks}`}
                  onSelect={(place) => {
                    setMapEndpoint(null);
                    const elsewhere = japanIdOf(place.id);
                    if (elsewhere) {
                      openJapan(elsewhere);
                      setTablePicks((n) => n + 1);
                      return;
                    }
                    if (routeSetup || showToBox || destinationLoading) {
                      edit({
                        type: "startSet",
                        start: { by: "search", place },
                      });
                    } else if (mayFold && known(place.id)) {
                      openOnTable(place.id);
                      setTablePicks((n) => n + 1);
                      return;
                    } else {
                      setExplorePlace(place);
                    }
                    setFlyTo(place.coord);
                  }}
                  onClear={() => {
                    if (explorePlace) {
                      setExplorePlace(null);
                      focusTripHeader();
                    } else edit({ type: "startCleared" });
                  }}
                  near={near}
                />
              }
              to={
                <DestinationBox
                  to={toPlace}
                  near={near}
                  onChoose={(place) => {
                    setMapEndpoint(null);
                    edit({ type: "destinationChosen", place });
                  }}
                  onClear={removeDestination}
                />
              }
              onClose={() => closeRouteSetup("cancel")}
              swap={
                <SwapButton
                  disabled={!canSwap}
                  onClick={() => edit({ type: "swapped" })}
                />
              }
              startOffers={
                linkRead &&
                origin === null && (
                  <StartOffers
                    hotel={
                      hotel && hotel.id !== toPlace?.id
                        ? shownName(hotel, locale, t)
                        : null
                    }
                    onHotel={() => {
                      if (hotel)
                        edit({
                          type: "startSet",
                          start: { by: "saved", place: hotel },
                        });
                    }}
                    onLocate={locateMe}
                    locating={locating}
                    error={locateError}
                  />
                )
              }
              saveDestination={toPlace && <SaveButton place={toPlace} />}
              categories={
                <CategoryChips
                  category={searchCategory}
                  onChange={setSearchCategory}
                  className={cn(
                    // a phone on its side has no room for this row once a start's actions
                    // show: it pushed the header over the map credits
                    origin && "max-md:[@media(max-height:479px)]:hidden",
                    // v1.38: away from home they are in the search panel
                    quietTop && "max-md:hidden",
                  )}
                />
              }
              hidePlaceCardOnPhone={cardOpen}
              placeCard={
                explorePlace ? (
                  <PlaceCard
                    place={{
                      ...explorePlace,
                      kind: kindFromSuggestion(explorePlace.kind),
                    }}
                    {...resortLine(
                      explorePlace.id,
                      explorePlace.kind === "resort" ? explorePlace.name : null,
                    )}
                    onBus={
                      explorePlace.kind === "stop"
                        ? () => {
                            edit({ type: "modeChanged", mode: "bus" });
                            startFromExplored(explorePlace);
                            setShowNight(false);
                          }
                        : undefined
                    }
                    onStart={() => {
                      startFromExplored(explorePlace);
                      focusTripHeader();
                    }}
                    onDirections={() => {
                      edit({ type: "destinationChosen", place: explorePlace });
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
                      {...resortLine(fromPlace.id, fromPlace.name)}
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
          raiseKey={`${savedOpen}|${mode}|${routeSetup}|${todayAsked}`}
          // a destination with no start: the sheet would hold only the hint on how to set one
          hiddenOnPhone={noStart && !savedOpen && showToBox}
          slim={slimSheet}
          home={atHome}
          lowered={atHome && in3D}
          pill={atHome && !explorePlace}
        >
          {savedOpen ? (
            <SavedPanel
              onSeeJapan={async (id) => {
                const token = ++seeJapanToken.current;
                const list =
                  japan.resorts ??
                  (await queryClient
                    .fetchQuery(japanResortsQuery)
                    .catch(() => null));
                if (seeJapanToken.current !== token) return;
                if (list && !list.some((r) => r.id === id)) {
                  const savedPlace = findPlace(
                    savedState,
                    `${JAPAN_PREFIX}${id}`,
                  );
                  setSavedNotice(
                    t.resortOffMap(
                      savedPlace ? shownName(savedPlace, locale, t) : id,
                    ),
                  );
                  return;
                }
                setSavedOpen(false);
                openJapan(id);
              }}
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
                  point: {
                    coord: place.coord,
                    name: place.name,
                    nameJa: place.nameJa,
                    id: place.kind === "pin" ? null : place.id,
                  },
                });
                setSavedOpen(false);
              }}
              onClose={() => setSavedOpen(false)}
              notice={savedNotice}
            />
          ) : atHome ? (
            // a shared link opens on its trip: until it is read, a home shown for a moment
            // would take a tap that the link's trip then throws away
            linkRead && (
              <RightNowHome
                origin={homeStart.coord}
                from={homeGeo ? "here" : hotel ? "hotel" : "station"}
                resorts={resorts.data ?? []}
                onSelectResort={openOnTable}
                onOpenBus={busFromHome}
                onPickDeparture={(opt) => {
                  busFromHome();
                  edit({ type: "busTapped", bus: opt });
                }}
              />
            )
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
                  (meeting?.name === toPlace?.name && !!meeting)) && (
                  <>
                    {meeting && meeting.name === toPlace?.name && (
                      <p className="text-sm font-semibold text-primary">
                        {t.meetLine(
                          meeting.at.replace("T", " · "),
                          meeting.name,
                        )}
                      </p>
                    )}
                    {routeSetup &&
                      (!origin || !hasDestination || mapEndpoint) && (
                        <EndpointPicker
                          picking={mapEndpoint}
                          onPick={setMapEndpoint}
                        />
                      )}
                  </>
                )
              }
              placeStrip={
                <TripPanel
                  stops={tripStops}
                  addStopRef={addStopRef}
                  near={near}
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
                      name: shownName(busPlace, locale, t),
                      result: busResults.toPlace,
                      onClear: removeDestination,
                    }
                  }
                  journeys={busResults.journeys}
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
                  onPlanReturn={
                    canSwap
                      ? () => {
                          edit({ type: "swapped" });
                          document.getElementById("depart-at")?.focus();
                        }
                      : undefined
                  }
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
                    onOpenResort={(id) => card.openResort(id)}
                    origin={origin}
                    originName={originName}
                  />
                )
              }
            />
          )}
        </BottomSheet>
      )}
      <div aria-hidden="true" className="map-placeholder" />
      {/* the flat map has its own relief to look at meanwhile; the stage is dark */}
      {in3D && !tiles && !noGraphics && (
        <output className="table-loading">{t.loadingTerrain}</output>
      )}
      {noGraphics && (
        <div role="alert" data-no-graphics className="no-graphics">
          <strong>{t.noGraphics}</strong> {t.noGraphicsHelp}
        </div>
      )}
      {/* after the sheet in the DOM, so Tab reaches the search box before the map's
          ~20 markers and links (T78); it paints below everything (z-index 0) */}
      <MapView
        onTiles={() => setTiles(true)}
        onNoGraphics={() => setNoGraphics(true)}
        terrainStyle={layers.style}
        slimSheet={slimSheet}
        // the valley's own sky, not a glow over all of Japan
        weather={(!japan.far && weatherShown) || null}
        snowByResort={snowByResort}
        snowWaiting={snowWaiting}
        resorts={resorts.data ?? []}
        // an open stop box is choosing again, and a resort can be tapped as the stop
        shownResortIds={placingStop ? undefined : shownResortIds}
        japan={japan.onMap}
        japanAsked={japanAsked}
        onSelectDot={(id) => {
          const elsewhere = japanIdOf(id);
          if (elsewhere) card.openJapan(elsewhere);
        }}
        onChooseDot={(id) => {
          const elsewhere = japanIdOf(id);
          if (!elsewhere) return;
          openedFrom.current = "[data-dot-list]";
          card.openJapan(elsewhere, true);
        }}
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
        // hotels belong to the street map, not the table
        lodging={in3D || !layers.hotels ? NO_PINS : lodgingPins}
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
        // its block is framed once it is there, not the bare ground before it
        card={
          card.onMap?.kind === "japan" &&
          in3D &&
          (!card.onMap.runIds || japanTable?.id !== card.onMap.id)
            ? { ...card.onMap, frame: null }
            : card.onMap
        }
        onDropPin={mapEndpoint ? pickEndpoint : card.dropPin}
        onMapTap={() => {
          // a finger's tap on bare ground closes what is open, else folds the panels away. It
          // never brings them: they come when asked for
          if (mayFold && !immersed && !card.view && !closeUp && !menu.open)
            fold();
          card.close();
          menu.setOpen(false);
        }}
        onGrab={() => {
          handMoved.current = true;
          if (mayFold && !card.view && !closeUp) foldAway();
        }}
        // under the sunlight projection, the hour picked there
        sun={thrown === "sun" ? (hours[hour]?.sun ?? null) : sun}
        sunHours={valleyHours.map((h) => h.sun)}
        airNow={airNow}
        onSelectSkiLine={card.selectLine}
        onChooseSkiLine={card.chooseLine}
        routeFilter={layers.routeFilter}
        showBusLines={layers.bus}
        onSelectBusStop={card.selectBusStop}
        onSelectCam={card.openCam}
        showCams={layers.cams}
        showSkiLines={layers.lifts}
        // a link may open on a trip: no table until it is read
        table={in3D && linkRead}
        tableLook={tableLook}
        projection={thrown}
        snowAhead={snowDay}
        projectionNamed={legend !== null}
        sunHour={hours[hour] ?? null}
        atHome={atHome && !card.view && !explorePlace && !closeUp}
        region={japanTable?.region ?? region}
        elsewhere={in3D ? japanTable : null}
        valleyAsked={valleyAsked}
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
        <MapControls
          menu={menu}
          layers={layers}
          onLayers={changeLayers}
          in3D={in3D}
          projections={
            in3D ? (japanArea ? JAPAN_PROJECTIONS : PROJECTIONS) : []
          }
          elsewhere={japanArea !== null}
          parchment={noBlock(cardJapan) ? null : (japanArea ?? cardJapan)}
          projection={thrown}
          onProjection={setProjection}
          onLook={() => {
            setTableLook(in3D ? "flat" : "full");
            if (!in3D) setPickedView(planning ? null : "table");
          }}
          onSwitchView={switchView}
          awayFromHakuba={awayFromHakuba}
          onJapan={switchJapan}
          locating={locating}
          locateError={locateError}
          onLocate={locateMe}
          quiet={quietTop}
          headerRoom={headerRoom}
        />
      )}
      {immersed && linkRead && !closeUp && !card.view && (
        // on a small phone the map's buttons are a row up here too: Share goes under Search
        <div className="fixed top-[calc(1rem+var(--safe-top))] left-[max(0.75rem,var(--safe-left))] z-[5] flex items-start gap-2 [@media(max-width:399px)_and_(max-height:639px)]:flex-col">
          <button
            type="button"
            ref={panelsBack}
            data-panels-back
            onClick={unfold}
            className="table-glass flex min-h-11 items-center gap-2 rounded-md px-3.5 text-sm font-semibold text-[#fff6e8]"
          >
            <Search size={17} aria-hidden />
            {t.panelsBack}
          </button>
          <ShareCard
            area="valley"
            className="table-glass rounded-md text-[#fff6e8]"
          />
        </div>
      )}
      {closeUp && (
        <button
          type="button"
          data-region-back
          onClick={japanArea ? leaveJapan : leaveArea}
          className="surface fixed top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] left-[max(0.75rem,var(--safe-left))] z-[5] flex min-h-11 items-center gap-1 rounded-full pr-4 pl-2.5 text-sm font-semibold text-slate-800 md:top-[calc(1rem+var(--safe-top))] md:left-[calc(27rem+var(--safe-left))]"
        >
          <ChevronLeft size={20} aria-hidden />
          {japanArea ? t.flatMap : t.wholeValley}
        </button>
      )}
      <VillageGuide
        resorts={resorts.data ?? []}
        origin={origin}
        onShow={(p) => {
          menu.setOpen(false);
          card.dropPin(p.coord, p.name, p.id);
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
          menu.setOpen(false);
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
          !!explorePlace ||
          immersed ||
          japanArea !== null ||
          (in3D && thrown !== null)
        }
        onRoute={(place, at) => {
          card.close();
          setExplorePlace(null);
          setRouteSetup(true);
          setMapEndpoint(null);
          menu.setOpen(false);
          edit({ type: "destinationChosen", place });
          setFlyTo(place.coord);
          setMeeting(at ? { at, name: place.name } : null);
        }}
      />
      {line && !thrown && (
        <div
          className={cn(
            "pointer-events-none fixed z-[4] max-md:right-15 max-md:left-2 max-md:bottom-[calc(var(--safe-bottom)+0.75rem)] md:bottom-14",
            immersed
              ? // on its side a phone has it on the window's edge, in the middle
                "md:left-1/2 md:-translate-x-1/2 [@media(max-height:479px)]:right-auto! [@media(max-height:479px)]:left-1/2! [@media(max-height:479px)]:-translate-x-1/2 [@media(max-height:479px)]:bottom-[max(0.5rem,var(--safe-bottom))]!"
              : "max-md:hidden md:left-[27rem]",
          )}
        >
          <TableNow
            now={now}
            {...(japanTable
              ? {
                  sun: japanTable.sun,
                  weather: japanTable.weather,
                  weatherAt: japanTable.hoursAsOf,
                  weatherWaiting: japanTable.waiting,
                  snow: [japanTable.record],
                  snowWaiting: japanTable.waiting,
                  runsOpen: {
                    status:
                      japanTable.labels.find((l) => l.id === japanTable.id)
                        ?.open ?? null,
                    at: japanTable.openSource?.at ?? null,
                  },
                }
              : {
                  sun,
                  weather: weather.data?.resorts ?? [],
                  weatherAt,
                  weatherWaiting: weather.isPending,
                  snow: [...snowByResort.values()],
                  snowWaiting,
                })}
            onShow={(p) => {
              setProjection(p);
              // its card stands where the button was
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>(
                    "[data-layer-tab][aria-pressed=true]",
                  )
                  ?.focus({ preventScroll: true }),
              );
            }}
          />
        </div>
      )}
      {legend && (
        <div
          className={`pointer-events-none fixed z-[4] ${immersed ? "max-md:bottom-[calc(var(--safe-bottom)+0.75rem)]" : atHome ? "max-md:bottom-[calc(max(18dvh,112px)+var(--safe-bottom)+0.5rem)]" : "max-md:bottom-[calc(40dvh+var(--safe-bottom)+0.5rem)]"} max-md:left-2 max-md:w-[calc(100vw-4.75rem)] md:bottom-14 md:left-[27rem] md:w-80`}
        >
          <ProjectionLegend
            shown={legend}
            onShow={setProjection}
            resorts={
              japanArea
                ? (japan.resorts?.filter((r) => r.id === japanArea) ?? [])
                : (resorts.data ?? [])
            }
            onSelectResort={(id) => {
              if (japanArea) {
                openedFrom.current = `[data-most-snow="${id}"]`;
                return card.openJapan(id, true);
              }
              if (placingStop) return edit({ type: "resortTapped", id });
              // the legend goes with the button pressed: focus goes to the card, and back
              openedFrom.current = `[data-most-snow="${id}"]`;
              card.openResort(id, true);
            }}
            snowDays={snowDays}
            snowDay={snowDay?.date ?? null}
            onSnowDay={setSnowDay}
            {...(japanTable
              ? {
                  snow: [{ ...japanTable.record, resortId: japanTable.id }],
                  weather: japanTable.weather,
                  weatherAt: japanTable.hoursAsOf,
                  weatherOld: isStale(japanTable.hoursAsOf, now),
                  hoursSource: japanTable.hoursSource,
                  hoursAsOf: japanTable.hoursAsOf,
                  hoursAt: japan.resorts?.find((r) => r.id === japanTable.id),
                  elsewhere: japanTable,
                }
              : {
                  snow: [...snowByResort.values()],
                  weather: weather.data?.resorts ?? [],
                  weatherAt,
                  weatherOld,
                  hoursSource: forecast?.hoursSource ?? null,
                  hoursAsOf: forecast?.hoursAsOf ?? null,
                  hoursAt: resorts.data?.find(
                    (r) => r.id === forecast?.resortId,
                  ),
                })}
            hours={hours}
            hour={hour}
            onHour={setPickedHour}
            onClose={() => {
              const was = projection;
              setProjection(null);
              // back to the number that opened it, if it has one
              requestAnimationFrame(() =>
                (
                  document.querySelector<HTMLElement>(`[data-now="${was}"]`) ??
                  menu.button.current
                )?.focus({ preventScroll: true }),
              );
            }}
          />
        </div>
      )}
      <OfflineBanner />
      {card.view}
      <StampMoment />
      <AgentActivityHud />
    </main>
  );
}

/** Choose the start or the destination by a tap on the map. */
function EndpointPicker({
  picking,
  onPick,
}: {
  picking: "from" | "to" | null;
  onPick: (end: "from" | "to" | null) => void;
}) {
  const { t } = useI18n();
  const button = (label: string, end: "from" | "to" | null) => (
    <button
      type="button"
      className="min-h-11 text-sm text-primary underline"
      onClick={() => onPick(end)}
    >
      {label}
    </button>
  );
  return (
    <fieldset
      aria-label={t.pickEndpoint}
      className="m-0 flex flex-wrap gap-2 border-0 p-0"
    >
      {picking ? (
        <>
          <output className="text-sm">
            {picking === "from" ? t.chooseStartOnMap : t.chooseDestOnMap}
          </output>
          {button(t.cancelMapSelection, null)}
        </>
      ) : (
        <>
          {button(t.pickStartOnMap, "from")}
          {button(t.pickDestOnMap, "to")}
        </>
      )}
    </fieldset>
  );
}
