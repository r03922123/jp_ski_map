"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BusFront,
  CableCar,
  ChevronLeft,
  Layers,
  LocateFixed,
  Map as MapIcon,
  Mountain,
  Route,
  Search,
  Video,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { BusPanel } from "@/components/BusPanel";
import { Hero, heroPose } from "@/components/HeroMarker";
import { HotelButton } from "@/components/HotelButton";
import { ImportDialog } from "@/components/ImportDialog";
import { LanguageToggle } from "@/components/LanguageToggle";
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
  busMapQuery,
  type Coord,
  resortsQuery,
  type SearchCategory,
  type Suggestion,
  skiDaysQuery,
  weatherQuery,
} from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import { HAKUBA_VIEW, showsValley } from "@/lib/map-config";
import { usePilotMap } from "@/lib/nav/use-pilot-map";
import { usePilotSession } from "@/lib/nav/use-pilot-session";
import { firstSunnyHour, PROJECTIONS, type Projection } from "@/lib/projection";
import { useRegion } from "@/lib/region";
import {
  hotelOf,
  kindFromSuggestion,
  placeAt,
  useSaved,
  visibleMarkers,
} from "@/lib/saved-places";
import { useResortSnow } from "@/lib/snow-contract";
import { isStale } from "@/lib/snow-source";
import { setTableLook, useTableLook } from "@/lib/table";
import { sunNow } from "@/lib/table-light/now";
import { shownTrip } from "@/lib/trip-places";
import { DEFAULT_RANK, type MapMode, type RankOptions } from "@/lib/url-state";
import { useBusTrip } from "@/lib/use-bus-trip";
import { useLodging, useRanking } from "@/lib/use-lists";
import { useMapCard } from "@/lib/use-map-card";
import { useNow } from "@/lib/use-now";
import { useModeDurations, useRoutes } from "@/lib/use-routes";
import { pinPlace, type TripEvent, useTrip } from "@/lib/use-trip";
import { useViewUrl } from "@/lib/use-view-url";
import { cn } from "@/lib/utils";

// MapLibre needs WebGL and `window`, so the map is rendered in the browser only.
/** Whose forecast says what the sky does in the chosen hour: the valley's largest. */
const SUN_RESORT = "happo-one";
const NO_PINS: ReturnType<typeof useLodging> = [];
/** Until a sheet that was asked for stands still: BottomSheet's transition, 200 ms. */
const PANEL_MOVES_MS = 260;

const MapView = dynamic(() => import("./MapView"), { ssr: false });

const LAYER_BUTTON =
  "flex min-h-11 items-center justify-center gap-1 rounded-xl bg-slate-100 px-1 font-medium leading-tight [word-break:keep-all] aria-pressed:bg-primary aria-pressed:text-white";

/** A named row of the layers panel: three to a line on a phone's sheet, two in the pop-up. */
function LayerGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <fieldset className="grid grid-cols-2 gap-1 max-md:[@media(min-height:480px)]:grid-cols-3">
      <legend className="mb-1 text-xs font-semibold">{name}</legend>
      {children}
    </fieldset>
  );
}

export function MapShell() {
  const { locale, t } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const [tiles, setTiles] = useState(false);
  const [routeSetup, setRouteSetup] = useState(false);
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
      if (at !== from && at instanceof HTMLInputElement) return;
      tripHeader.current?.focus();
    });
  }
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator))
      return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const at = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (isNearHakuba(at)) setHomeGeo(at); // elsewhere, the station's buses
      },
      () => {
        // Denied or unavailable: RightNowHome falls back to Hakuba Station
      },
      { maximumAge: 120_000, timeout: 6_000 },
    );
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
  useEffect(() => {
    if (!savedOpen) setSavedNotice(null);
  }, [savedOpen]);
  const [flyTo, setFlyTo] = useState<Coord | null>(null);
  const [view, setView] = useState<{ bbox: Bbox; zoom: number } | null>(null);
  const [rankOptions, setRankOptions] = useState<RankOptions>(DEFAULT_RANK);
  // table or field: picked by hand, or null to follow the trip (SPEC-hakuba-table T4)
  const [pickedView, setPickedView] = useState<MapMode | null>(null);
  const tableLook = useTableLook();
  // what is thrown onto the table, one at a time (T3)
  const [projection, setProjection] = useState<Projection | null>(null);
  const [pickedHour, setPickedHour] = useState<number | null>(null);
  const resorts = useQuery(resortsQuery);
  // the resort the table is close up on (SPEC-hakuba-table T4)
  const [area, setArea] = useState<string | null>(null);
  const [valleyAsked, setValleyAsked] = useState(0);
  const linkRead = useViewUrl({
    view: pickedView,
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
  const { byResort: snowByResort, waiting: snowWaiting } = useResortSnow();
  const lodgingPins = useLodging(view);
  const { ranking, rankingState } = useRanking(mode, origin, rankOptions);

  const savedState = useSaved();
  // Night bus: the shown trip reads it (night buses draw no trip), then the bus answers
  const [showNight, setShowNight] = useState(false);
  const [meeting, setMeeting] = useState<{ at: string; name: string } | null>(
    null,
  );
  const [layersOpen, setLayersOpen] = useState(false);
  const layersButton = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState("Alpine");
  useBackToClose(layersOpen, () => setLayersOpen(false));
  const closeLayers = () => {
    setLayersOpen(false);
    layersButton.current?.focus({ preventScroll: true });
  };
  // the open menu lies over the search panel on a phone: a search closes it
  useEffect(() => {
    if (!layersOpen) return;
    const onFocus = (e: FocusEvent) => {
      if ((e.target as Element).matches("[role=combobox]"))
        setLayersOpen(false);
    };
    // the topmost thing open, so its Escape comes before a card's or the folded panels'
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      setLayersOpen(false);
      layersButton.current?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [layersOpen]);
  const [showCams, setShowCams] = useState(false);
  const [showSkiLines, setShowSkiLines] = useState(true);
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
  // nowhere to go is the whole valley on the table again, also with a start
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
  const card = useMapCard({
    resorts: resorts.data,
    weather: weather.data,
    snowByResort,
    piloting,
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
            pin: { coord: stop.coord, name: stop.name, id: stop.stopId },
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
            <>
              <SaveButton
                place={placeAt(savedState, pin.coord) ?? pinPlace(pin)}
              />
              <HotelButton
                place={placeAt(savedState, pin.coord) ?? pinPlace(pin)}
              />
            </>
          }
        />
      );
    },
  });
  // the search panel's resort line opens that resort's page, which takes the focus; the line
  // is not there while a phone's card is open, and has the focus back when it closes
  const openedFromLine = useRef(false);
  const openFromLine = (id: string) => {
    openedFromLine.current = true;
    card.openResort(id, true);
  };
  // the Right-now home's start: where the user is, else My hotel, else the station
  const hotel = hotelOf(savedState);
  const homeStart = homeGeo
    ? { coord: homeGeo, name: t.yourLocation }
    : hotel
      ? { id: hotel.id, coord: hotel.coord, name: hotel.name }
      : {
          id: HAKUBA_STATION.id,
          coord: HAKUBA_STATION.coord,
          name: locale === "ja" ? HAKUBA_STATION.nameJa : HAKUBA_STATION.name,
        };
  const savedMarkers = useMemo(() => visibleMarkers(savedState), [savedState]);
  const addStopRef = useRef<HTMLButtonElement>(null);
  // the sheet shows DirectionsPanel, whose sticky ETA + Start row is the landscape bar
  const slimSheet =
    !savedOpen && origin !== null && mode !== "bus" && routeData !== null;

  const noStart = origin === null && !routeSetup && filledStops.length === 0;
  const atHome = !savedOpen && noStart && !showToBox;
  // phones (v1.38): what is open below needs the room, so the top gives up what can wait
  const cardOpen = card.view !== null;
  useEffect(() => {
    if (cardOpen || !openedFromLine.current) return;
    openedFromLine.current = false;
    document
      .querySelector<HTMLElement>("[data-place-card-resort]")
      ?.focus({ preventScroll: true });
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
  const planning = noStart && !showToBox && !hasDestination;
  const stage = planning ? "plan" : hasDestination ? "trip" : "start";
  const [lastStage, setLastStage] = useState<typeof stage | null>(null);
  if (linkRead && lastStage !== stage) {
    setLastStage(stage);
    // a removed destination leaves the field, though its start stays
    if (lastStage !== null)
      setPickedView(lastStage === "trip" && stage === "start" ? "table" : null);
  }
  const mapView: MapMode = piloting
    ? "field"
    : (pickedView ?? (planning ? "table" : "field"));
  // a resort's card, however it was opened, takes the table to that resort, and it stays
  // there when the card closes; leaving the table or choosing where to go leaves it too
  const known = (id: string | null) =>
    resorts.data?.find((r) => r.id === id)?.id ?? null;
  const cardResort = card.onMap?.kind === "resort" ? card.onMap.id : null;
  const wantedArea =
    mapView !== "table" || hasDestination || filledStops.length > 0
      ? null
      : (known(cardResort) ?? (resorts.data ? known(area) : area));
  if (linkRead && wantedArea !== area) setArea(wantedArea);
  const region = useRegion(resorts.data?.find((r) => r.id === area));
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
  // an old phone, or one whose owner said so, gets the flat map in both
  const in3D =
    mapView === "table" && (tableLook === "auto" || tableLook === "full");

  // this hour on the table (T7): where the sun is, and the weather unless it is old
  const skiDays = useQuery({ ...skiDaysQuery, enabled: in3D });
  const now = useNow(in3D ? 60_000 : null);
  const forecast =
    skiDays.data?.find((d) => d.resortId === SUN_RESORT) ?? skiDays.data?.[0];
  // an answer kept offline from before the API sent the sun has none
  const hours = (forecast?.hours ?? []).filter((h) => h.sun);
  const hour = Math.min(pickedHour ?? firstSunnyHour(hours), hours.length - 1);
  const weatherAt = weather.data?.asOf ?? null;
  const weatherOld = isStale(weatherAt, now);
  const airNow = useMemo(
    () => (weatherOld ? [] : (weather.data?.resorts ?? [])),
    [weatherOld, weather.data],
  );
  const sun = in3D ? sunNow(hours, now) : null;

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
  const fold = () => {
    foldAway();
    setLayersOpen(false);
    if (!area && !handMoved.current) frameValley();
  };
  const unfold = () => {
    setFolded(false);
    setTodayAsked((n) => n + 1);
    // once the panel is up, for the room it leaves
    if (!area && !handMoved.current)
      framing.current = window.setTimeout(() => {
        if (!handMoved.current) frameValley();
      }, PANEL_MOVES_MS);
    layersButton.current?.focus({ preventScroll: true });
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
    in3D && !card.view && !savedOpen && !explorePlace ? projection : null;
  const line =
    in3D &&
    linkRead &&
    planning &&
    atHome &&
    !explorePlace &&
    !card.view &&
    !area;

  // lift lines are on from the start, so they are not counted
  const layerCount =
    Number(showBusLines) + Number(showCams) + Number(in3D && !!projection);
  const headerRoom = `${immersed ? 0 : tripHeaderHeight}px`;
  return (
    <main
      className="fixed inset-0"
      aria-labelledby="app-title"
      style={{ "--trip-header-height": headerRoom } as CSSProperties}
      data-map-loaded={loaded}
      data-map-tiles={tiles}
      data-theme={style}
      data-map-view={in3D ? "table" : "field"}
      data-map-mode={mapView}
      data-table-look={tableLook}
      data-projection={(in3D && projection) || undefined}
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
                    className="hidden sm:block group-has-[input:focus]/bar:block"
                    size={16}
                    aria-hidden
                  />
                  <span className="group-has-[input:focus]/bar:sr-only">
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
                  searchIcon={!routeSetup && !showToBox}
                  categoriesInPanel={
                    quietTop && !routeSetup && !showToBox && !destinationLoading
                  }
                  category={searchCategory}
                  onCategoryChange={setSearchCategory}
                  // the top card reads From → To (BC-L1): never blank while there is a start
                  label={
                    explorePlace?.name ?? searchLabel ?? fromPlace?.name ?? null
                  }
                  labelId={explorePlace?.id}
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
              startOffers={
                linkRead &&
                origin === null && (
                  <StartOffers
                    hotel={
                      hotel && hotel.id !== toPlace?.id ? hotel.name : null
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
              placeCard={(() => {
                const weatherById = new Map(
                  weather.data?.resorts.map((w) => [w.resortId, w]) ?? [],
                );
                const findResort = (id?: string, name?: string) =>
                  resorts.data?.find(
                    (r) =>
                      r.id === id ||
                      (name &&
                        (r.name.en.toLowerCase() === name.toLowerCase() ||
                          r.name.ja === name)),
                  ) ?? null;

                if (explorePlace) {
                  const matched =
                    explorePlace.kind === "resort"
                      ? findResort(explorePlace.id, explorePlace.name)
                      : findResort(explorePlace.id);
                  return (
                    <PlaceCard
                      place={{
                        ...explorePlace,
                        kind: kindFromSuggestion(explorePlace.kind),
                      }}
                      resort={matched}
                      snow={
                        matched ? (snowByResort.get(matched.id) ?? null) : null
                      }
                      isOpen={
                        matched
                          ? (weatherById.get(matched.id)?.isOpen ?? null)
                          : null
                      }
                      onDetails={() => matched && openFromLine(matched.id)}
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
                  );
                }
                if (fromPlace && !destinationLoading) {
                  const matched = findResort(fromPlace.id, fromPlace.name);
                  return (
                    <PlaceCard
                      place={fromPlace}
                      resort={matched}
                      snow={
                        matched ? (snowByResort.get(matched.id) ?? null) : null
                      }
                      isOpen={
                        matched
                          ? (weatherById.get(matched.id)?.isOpen ?? null)
                          : null
                      }
                      onDetails={() => matched && openFromLine(matched.id)}
                      onDirections={() => edit({ type: "directions" })}
                    />
                  );
                }
                return null;
              })()}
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
                onSelectResort={(id) => {
                  // the resort is looked at on the table, not under the list
                  foldAway();
                  card.openResort(id, true);
                }}
                onOpenBus={() => {
                  edit({
                    type: "startSet",
                    start: {
                      by: "pin",
                      pin: homeStart,
                    },
                  });
                  edit({ type: "modeChanged", mode: "bus" });
                }}
                onPickDeparture={(opt) => {
                  edit({
                    type: "startSet",
                    start: {
                      by: "pin",
                      pin: homeStart,
                    },
                  });
                  edit({ type: "modeChanged", mode: "bus" });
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
                        {t.planReturn}
                      </button>
                    )}
                    {routeSetup &&
                      (!origin || !hasDestination || mapEndpoint) && (
                        <fieldset
                          aria-label={t.pickEndpoint}
                          className="m-0 flex flex-wrap gap-2 border-0 p-0"
                        >
                          {mapEndpoint ? (
                            <>
                              <output className="text-sm">
                                {mapEndpoint === "from"
                                  ? t.chooseStartOnMap
                                  : t.chooseDestOnMap}
                              </output>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint(null)}
                              >
                                {t.cancelMapSelection}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint("from")}
                              >
                                {t.pickStartOnMap}
                              </button>
                              <button
                                type="button"
                                className="min-h-11 text-sm text-primary underline"
                                onClick={() => setMapEndpoint("to")}
                              >
                                {t.pickDestOnMap}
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
      {in3D && !tiles && (
        <output className="table-loading">{t.loadingTerrain}</output>
      )}
      {/* after the sheet in the DOM, so Tab reaches the search box before the map's
          ~20 markers and links (T78); it paints below everything (z-index 0) */}
      <MapView
        onTiles={() => setTiles(true)}
        terrainStyle={style}
        slimSheet={slimSheet}
        weather={weather.data ?? null}
        snowByResort={snowByResort}
        snowWaiting={snowWaiting}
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
        // hotels belong to the street map, not the table
        lodging={in3D ? NO_PINS : lodgingPins}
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
          // a finger's tap on bare ground closes what is open, else folds the panels away. It
          // never brings them: they come when asked for
          if (mayFold && !immersed && !card.view && !area && !layersOpen)
            fold();
          card.close();
          setLayersOpen(false);
        }}
        onGrab={() => {
          handMoved.current = true;
          if (mayFold && !card.view && !area) foldAway();
        }}
        // under the sunlight projection, the hour picked there
        sun={projection === "sun" ? (hours[hour]?.sun ?? null) : sun}
        sunHours={hours.map((h) => h.sun)}
        airNow={airNow}
        onSelectSkiLine={card.selectLine}
        onChooseSkiLine={card.chooseLine}
        routeFilter={routeFilter}
        showBusLines={showBusLines}
        onSelectBusStop={card.selectBusStop}
        onSelectCam={card.openCam}
        showCams={showCams}
        showSkiLines={showSkiLines}
        // a link may open on a trip: no table until it is read
        table={in3D && linkRead}
        tableLook={tableLook}
        projection={projection}
        projectionNamed={legend !== null}
        sunHour={hours[hour] ?? null}
        atHome={atHome && !card.view && !explorePlace && !area}
        region={region}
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
        // only the buttons take pointers: the rest of the column's box (the room beside the
        // narrower buttons) is map, which a touch there should pan or long-press
        // below 640 px of height the column reached the raised credits: a row under the trip
        // header, under it and the sheet (z-10), so their suggestion lists cover the row
        <div
          data-map-controls
          className={cn(
            "pointer-events-none fixed top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] [&>*]:pointer-events-auto right-[max(0.625rem,var(--safe-right))] flex flex-col items-end gap-2 max-md:[@media(max-height:479px)]:right-[calc(3.5rem+var(--safe-right))] max-md:[@media(max-height:639px)]:flex-row max-md:[@media(max-height:639px)]:flex-wrap max-md:[@media(max-height:639px)]:justify-end max-md:[@media(max-height:639px)]:max-w-[calc(100vw-1.25rem)] md:top-[calc(1rem+var(--safe-top))] md:right-[max(1rem,var(--safe-right))]",
            // an open menu may reach down over a short phone's sheet (z-10) and card (z-30)
            layersOpen ? "z-[5] max-md:z-[35]" : "z-[5]",
          )}
          style={{ "--trip-header-height": headerRoom } as CSSProperties}
        >
          <div
            // v1.38: only a picture, so on a short phone it gives its place to the map
            className="surface pointer-events-none! grid size-11 place-items-center rounded-full max-md:[@media(max-height:759px)]:hidden"
            data-rider-badge=""
          >
            <Hero pose="idle" alt="Rider avatar" scale={1.5} />
          </div>
          {/* v1.38: on a phone the map's buttons are one strip (globals.css) */}
          <div
            data-map-buttons
            className={cn("relative", layersOpen && "z-10")}
          >
            <button
              type="button"
              className="surface relative grid size-11 place-items-center rounded-full text-slate-800"
              ref={layersButton}
              aria-label={t.mapLayers}
              aria-expanded={layersOpen}
              aria-describedby={layerCount ? "layer-count" : undefined}
              onClick={() => setLayersOpen(!layersOpen)}
            >
              {showBusLines && routeFilter ? (
                <span className="font-bold text-sm text-primary">
                  {routeFilter.toUpperCase()}
                </span>
              ) : (
                <Layers size={21} aria-hidden />
              )}
              {layerCount > 0 ? (
                <>
                  <span
                    aria-hidden
                    data-layer-count
                    className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-primary text-[11px] font-bold leading-none text-white ring-2 ring-white"
                  >
                    {layerCount}
                  </span>
                  <span id="layer-count" hidden>
                    {t.layersOn(layerCount)}
                  </span>
                </>
              ) : (
                !showSkiLines && (
                  <span className="absolute top-0 right-0 size-3 rounded-full bg-primary ring-2 ring-white" />
                )
              )}
            </button>
            {layersOpen && (
              // T11: a sheet from the bottom edge on an upright phone, else a pop-up by the
              // button. Only the middle scrolls: the language on the foot is always in sight
              <fieldset
                data-layers-panel
                className="surface absolute top-0 right-13 max-md:[@media(max-height:479px)]:top-13 [@media(max-height:479px)]:top-13 [@media(max-height:479px)]:right-0 flex w-72 max-w-[calc(100vw-5rem)] flex-col rounded-2xl text-sm max-h-[calc(100dvh-var(--trip-header-height)-var(--safe-top)-5.5rem)] md:max-h-[calc(100dvh-var(--safe-top)-5.5rem)] md:[@media(min-height:480px)]:max-h-[min(36rem,calc(100dvh-8rem))]"
              >
                <legend className="sr-only">{t.mapLayers}</legend>
                <div className="grid min-h-0 gap-2 overflow-auto overscroll-contain p-3">
                  {in3D && (
                    <LayerGroup name={t.projection}>
                      {PROJECTIONS.map((p) => (
                        <button
                          type="button"
                          key={p}
                          aria-pressed={projection === p}
                          data-projection={p}
                          onClick={() => {
                            setProjection(projection === p ? null : p);
                            closeLayers();
                          }}
                          className={LAYER_BUTTON}
                        >
                          {t.projections[p]}
                        </button>
                      ))}
                    </LayerGroup>
                  )}
                  <LayerGroup name={t.onTheMap}>
                    {[
                      {
                        id: "bus",
                        label: t.busLines,
                        Icon: BusFront,
                        active: showBusLines,
                        run: () => {
                          if (showBusLines && card.isBusStop) card.close();
                          setShowBusLines(!showBusLines);
                        },
                      },
                      {
                        id: "lifts",
                        label: t.liftLines,
                        Icon: CableCar,
                        active: showSkiLines,
                        run: () => setShowSkiLines(!showSkiLines),
                      },
                      {
                        id: "cams",
                        label: t.cams,
                        Icon: Video,
                        active: showCams,
                        run: () => setShowCams(!showCams),
                      },
                    ].map(({ id, label, active, run, Icon }) => (
                      <button
                        type="button"
                        key={id}
                        aria-pressed={active}
                        onClick={run}
                        // on the sheet the icon is over the word: 320 px holds the Japanese
                        className={cn(
                          LAYER_BUTTON,
                          "max-md:[@media(min-height:480px)]:flex-col max-md:[@media(min-height:480px)]:gap-0.5 max-md:[@media(min-height:480px)]:text-xs",
                        )}
                      >
                        <Icon size={16} aria-hidden className="shrink-0" />
                        {label}
                      </button>
                    ))}
                    {showBusLines && (
                      <label className="col-span-full text-xs font-semibold">
                        {t.shuttleRoute}
                        <select
                          className="block w-full rounded-lg border px-2 text-sm min-h-11"
                          value={routeFilter}
                          onChange={(e) => setRouteFilter(e.target.value)}
                        >
                          <option value="">{t.allRoutes}</option>
                          {routeIds.map((id) => (
                            <option key={id} value={id}>
                              {id.toUpperCase()}
                            </option>
                          ))}
                        </select>
                        {routeFilter && (
                          <span className="text-muted-foreground font-normal">
                            {t.allStopPinsVisible}
                          </span>
                        )}
                      </label>
                    )}
                  </LayerGroup>
                  <LayerGroup name={t.mapLook}>
                    <div className="col-span-full flex gap-1 max-md:flex-row md:flex-col">
                      <button
                        type="button"
                        aria-pressed={in3D}
                        data-3d-toggle
                        onClick={() => {
                          setTableLook(in3D ? "flat" : "full");
                          if (!in3D) setPickedView(planning ? null : "table");
                        }}
                        className={cn(LAYER_BUTTON, "max-md:w-20")}
                      >
                        <Mountain size={16} aria-hidden />
                        {t.view3D}
                      </button>
                      <div className="flex flex-1 rounded-xl bg-slate-100">
                        {["Alpine", "Relief", "Sport"].map((t) => (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={style === t}
                            onClick={() => setStyle(t)}
                            className="min-h-11 flex-1 rounded-xl text-xs font-semibold aria-pressed:bg-white aria-pressed:text-primary"
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  </LayerGroup>
                </div>
                {/* the open menu would lie over the toggle under the buttons, so it takes it in */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5">
                  <button
                    type="button"
                    onClick={closeLayers}
                    className="min-h-11 rounded-full px-3 font-semibold"
                  >
                    {t.closeWord}
                  </button>
                  <LanguageToggle compact />
                </div>
              </fieldset>
            )}
            <button
              type="button"
              data-view-switch={in3D ? "table" : "field"}
              aria-label={in3D ? t.toField : t.toTable}
              onClick={() => {
                const next = in3D ? "field" : "table";
                // asking for the table on a device that was given the flat map
                if (!in3D && (tableLook === "slow" || tableLook === "flat"))
                  setTableLook("full");
                setPickedView(
                  next === (planning ? "table" : "field") ? null : next,
                );
                setLayersOpen(false);
                // asked for, the model gets the whole screen
                setFolded(next === "table" && planning && atHome);
                handMoved.current = false;
                if (next === "table") {
                  card.close();
                  setArea(null);
                  frameValley();
                }
              }}
              className="surface flex size-11 flex-col items-center justify-center rounded-full text-[10px] font-semibold leading-none text-slate-800"
            >
              {in3D ? (
                <MapIcon size={18} aria-hidden />
              ) : (
                <Mountain size={18} aria-hidden />
              )}
              {in3D ? t.viewField : t.viewTable}
            </button>
            <button
              type="button"
              aria-label={t.useMyLocation}
              disabled={locating}
              onClick={locateMe}
              className="flex size-11 items-center justify-center rounded-full border border-border bg-card/95 text-card-foreground shadow-md backdrop-blur-sm transition-colors hover:bg-card disabled:opacity-60"
            >
              <LocateFixed aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div
            data-language
            className={cn(
              "flex",
              quietTop && "max-md:hidden",
              layersOpen && "hidden",
            )}
          >
            <LanguageToggle compact />
          </div>
          {locateError && (
            // its own line, also where the buttons are a row
            <div
              data-locate-error
              className="pointer-events-none! flex w-full justify-end"
            >
              <output className="max-w-44 rounded-lg border bg-card/95 px-2.5 py-1 text-right text-xs text-destructive shadow-md">
                {locateError}
              </output>
            </div>
          )}
        </div>
      )}
      {immersed && linkRead && !area && !card.view && (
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
      {area && (
        <button
          type="button"
          data-region-back
          onClick={leaveArea}
          className="surface fixed top-[calc(1rem+var(--safe-top)+var(--trip-header-height))] left-[max(0.75rem,var(--safe-left))] z-[5] flex min-h-11 items-center gap-1 rounded-full pr-4 pl-2.5 text-sm font-semibold text-slate-800 md:top-[calc(1rem+var(--safe-top))] md:left-[calc(27rem+var(--safe-left))]"
        >
          <ChevronLeft size={20} aria-hidden />
          {t.wholeValley}
        </button>
      )}
      <VillageGuide
        resorts={resorts.data ?? []}
        origin={origin}
        onShow={(p) => {
          setLayersOpen(false);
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
          !!explorePlace ||
          immersed ||
          (in3D && projection !== null)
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
      {line && !projection && (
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
            sun={sun}
            weather={weather.data?.resorts ?? []}
            weatherAt={weatherAt}
            weatherWaiting={weather.isPending}
            snow={[...snowByResort.values()]}
            snowWaiting={snowWaiting}
            onShow={(p) => {
              setProjection(p);
              // its card stands where the button was
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>("[data-projection-legend] button")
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
            snow={[...snowByResort.values()]}
            weather={weather.data?.resorts ?? []}
            weatherAt={weatherAt}
            weatherOld={weatherOld}
            hours={hours}
            hour={hour}
            onHour={setPickedHour}
            hoursSource={forecast?.hoursSource ?? null}
            hoursAsOf={forecast?.hoursAsOf ?? null}
            hoursAt={resorts.data?.find((r) => r.id === forecast?.resortId)}
            onClose={() => {
              const was = projection;
              setProjection(null);
              // back to the number that opened it, if it has one
              requestAnimationFrame(() =>
                (
                  document.querySelector<HTMLElement>(`[data-now="${was}"]`) ??
                  layersButton.current
                )?.focus({ preventScroll: true }),
              );
            }}
          />
        </div>
      )}
      <OfflineBanner />
      {card.view}
      <StampMoment />
    </main>
  );
}
