import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { BusStopCard } from "@/components/BusStopCard";
import { CheckInButton } from "@/components/CheckInButton";
import { GoogleMapsLinks } from "@/components/GoogleMapsLinks";
import { HotelButton } from "@/components/HotelButton";
import { JapanResortCard, type NoTable } from "@/components/JapanResortCard";
import { LiveCamCard } from "@/components/LiveCamCard";
import { MappedRuns } from "@/components/MappedRuns";
import { type BusStopPick, lineColors } from "@/components/map/BusLinesLayer";
import type { SkiLine, SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { ResortCard } from "@/components/ResortCard";
import { ResortSources } from "@/components/ResortSources";
import { SaveButton } from "@/components/SaveButton";
import { SkiLineCard } from "@/components/SkiLineCard";
import { SkiLinePicker } from "@/components/SkiLinePicker";
import { StampStatus } from "@/components/StampStatus";
import {
  busMapQuery,
  type Coord,
  elevationProfilesQuery,
  type JapanResort,
  type Resort,
  type ResortWeather,
  skiDaysQuery,
  skiLinesQuery,
  type WeatherSnapshot,
} from "@/lib/api";
import { useBackToClose } from "@/lib/back-close";
import { confirmed, type Report } from "@/lib/course-report";
import { frameOf, JAPAN_PREFIX } from "@/lib/japan";
import type { CameraWishes } from "@/lib/map-camera";
import { spotsOf } from "@/lib/region";
import { routeBounds } from "@/lib/route-geo";
import { type Band, runGroups } from "@/lib/run-groups";
import type { PlaceInput } from "@/lib/saved-places";
import { resortSummary } from "@/lib/ski-stats";
import type { ResortSnow } from "@/lib/snow-contract";
import type { useJapan } from "@/lib/use-japan";
import { useNow } from "@/lib/use-now";
import type { TripPoint } from "@/lib/use-trip";

/**
 * What the map's one card is about: a dropped pin (or a tapped hotel pin), whose buttons are
 * touch's only way to edit the trip (docs/ux/behaviour-cards.md BC-A1); a tapped run or lift
 * (SPEC-ski-runs v1.1) with the point picked on its height profile (v1.4); or a resort (v1.4).
 * A pick replaces it whole, so the profile's point goes with its card.
 */
export type Picked =
  | { kind: "pin"; pin: TripPoint }
  // fromCard: picked from the list below, which unmounts with it
  | { kind: "line"; line: SkiLine; ring: Coord | null; fromCard?: boolean }
  // several runs or lifts under one tap (SPEC-ski-runs v1.6)
  | { kind: "lines"; lines: SkiLine[] }
  // fromCard: opened from the run or lift card's resort name, which unmounts with it
  | { kind: "resort"; band?: Band; resortId: string; fromCard: boolean }
  // one outside Hakuba Valley (SPEC-japan-resorts)
  | { kind: "japan"; band?: Band; resortId: string; fromCard: boolean }
  | { kind: "cam"; resortId: string }
  // a stop on the bus layer (SPEC-bus-schedules v1.5)
  | { kind: "busStop"; stop: BusStopPick };

/**
 * What the open card puts on the map (MapView's `card`): Google's red pin, or the run, lift
 * or resort outlined, with the profile's ring, and the frame of its whole lines once they
 * have loaded (v1.5).
 */
export type CardOnMap =
  | { kind: "pin"; at: Coord }
  | { kind: "line"; id: string; ring: Coord | null; frame: SkiFrame | null }
  | { kind: "lines"; frame: null }
  | { kind: "resort"; runIds?: string[]; id: string; frame: SkiFrame | null }
  | { kind: "japan"; runIds?: string[]; id: string; frame: SkiFrame | null };

type SkiFrame = NonNullable<CameraWishes["ski"]>;

type Shown = { card: Picked; lines: SkiLineFeature[]; onMap: CardOnMap };

/**
 * The card as this render shows it: what it puts on the map, and the whole lines it is about
 * (its run or lift, or all its resort's), none until the ski-lines query has loaded. While
 * navigating no card shows.
 */
export function shownCard(
  picked: Picked | null,
  {
    report,
    now = 0,
    lines = [],
    japan,
    piloting,
  }: {
    report?: Report | null;
    now?: number;
    lines?: SkiLineFeature[];
    /** the resorts outside the valley, once they have loaded */
    japan?: JapanResort[];
    piloting: boolean;
  },
): Shown | null {
  if (piloting || !picked) return null;
  if (picked.kind === "pin")
    return {
      card: picked,
      lines: [],
      onMap: { kind: "pin", at: picked.pin.coord },
    };
  if (picked.kind === "busStop")
    return {
      card: picked,
      lines: [],
      onMap: { kind: "pin", at: picked.stop.coord },
    };
  // nothing to frame before one is picked: the map stays where it was tapped
  if (picked.kind === "lines")
    return { card: picked, lines: [], onMap: { kind: "lines", frame: null } };
  if (picked.kind === "japan") {
    const resort = japan?.find((r) => r.id === picked.resortId);
    // a link may name a resort that isn't in the catalogue
    if (japan && !resort) return null;
    const own = lines.filter((f) => f.properties.resortId === picked.resortId);
    const selected = selectedRuns(picked, own, now, report);
    return {
      card: picked,
      lines: own,
      onMap: {
        kind: "japan",
        id: picked.resortId,
        // from the catalogue, so that it needn't wait for the lines
        frame: resort
          ? {
              key: `japan:${resort.id}`,
              bounds: frameOf(resort),
              north: true,
            }
          : null,
        ...selected,
      },
    };
  }
  const id = picked.kind === "line" ? picked.line.id : picked.resortId;
  const own = lines.filter((f) =>
    picked.kind === "line"
      ? f.properties.id === id
      : f.properties.resortId === id,
  );
  // whole, unlike a tap's tile-clipped geometry; an area frames by its outline
  const frame =
    own.length > 0
      ? {
          key: picked.kind === "line" ? id : `resort:${id}`,
          bounds: routeBounds(
            own.flatMap((f) =>
              f.geometry.type === "LineString"
                ? f.geometry.coordinates
                : f.geometry.coordinates[0],
            ),
          ),
          // the tilted table frames a line by its heights too (v1.6)
          ...(picked.kind === "line" && { spots: own.flatMap(spotsOf) }),
        }
      : null;
  return {
    card: picked,
    lines: own,
    onMap:
      picked.kind === "line"
        ? { kind: "line", id, ring: picked.ring, frame }
        : {
            kind: "resort",
            id,
            frame,
            ...(picked.kind === "resort" &&
              selectedRuns(picked, own, now, report)),
          },
  };
}

function selectedRuns(
  card: Extract<Picked, { kind: "japan" | "resort" }>,
  own: SkiLineFeature[],
  now: number,
  report?: Report | null,
) {
  if (!card.band) return;
  const groups = runGroups(own);
  const ids = groups[card.band];
  const live =
    card.kind === "resort" &&
    card.resortId === "iwatake" &&
    report &&
    confirmed(Object.values(groups).flat(), report, now);
  const runIds = live ? ids.filter((id) => live.open.includes(id)) : ids;
  if (!runIds.length) return;
  const matches = own.filter(
    (f) => f.properties.kind === "run" && runIds.includes(f.properties.id),
  );
  return {
    runIds,
    frame: {
      key:
        [card.kind, card.resortId, card.band].join(":") + (live ? ":open" : ""),
      bounds: routeBounds(
        matches.flatMap((f) =>
          f.geometry.type === "LineString"
            ? f.geometry.coordinates
            : f.geometry.coordinates[0],
        ),
      ),
      spots: matches.flatMap(spotsOf),
    },
  };
}

const asPlace = (resort: Resort): PlaceInput => ({
  id: resort.id,
  kind: "resort",
  name: resort.name.en,
  nameJa: resort.name.ja,
  coord: resort.accessPoints[0].coord,
});

/**
 * The map's one card: which is open, the whole ski lines it reads, what it puts on the map,
 * and the card to render. A pin card's buttons edit the trip, so the caller draws it.
 */
export function useMapCard({
  mode,
  resorts,
  weather,
  snowByResort,
  piloting,
  pinCard,
  onResortDirections,
  onBusStop,
  japan,
  onJapanTable,
  whyNoTable,
}: {
  mode: string;
  resorts: Resort[] | undefined;
  weather?: WeatherSnapshot | null;
  snowByResort?: Map<string, ResortSnow>;
  piloting: boolean;
  pinCard: (pin: TripPoint, close: () => void) => ReactNode;
  onBusStop?: (stop: BusStopPick, from: boolean) => void;
  onResortDirections?: (resortId: string) => void;
  /** shows a resort outside the valley on the 3D table; absent on it */
  onJapanTable?: () => void;
  /** why the flat map is there when the table was asked for */
  whyNoTable: (japanId: string) => NoTable | null;
  /** the resorts outside the valley, what they report, and the lines loaded so far */
  japan: Pick<ReturnType<typeof useJapan>, "resorts" | "snow" | "lines">;
}) {
  const weatherByResort = new Map<string, ResortWeather>(
    weather?.resorts.map((w) => [w.resortId, w]) ?? [],
  );
  const japanResort = (id: string) => japan.resorts?.find((r) => r.id === id);
  const isJapan = (id: string) => japanResort(id) !== undefined;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [previousMode, setPreviousMode] = useState(mode);
  if (previousMode !== mode) {
    setPreviousMode(mode);
    if ((picked?.kind === "resort" || picked?.kind === "japan") && picked.band)
      setPicked({ ...picked, band: undefined });
  }
  // the resort page: half the screen, or all of it (Back returns to the half)
  const [full, setFull] = useState(false);
  const onResort = picked?.kind === "resort";
  if (full && !onResort && picked?.kind !== "japan") setFull(false);
  useBackToClose(full, () => setFull(false));
  const profiles = useQuery({ ...elevationProfilesQuery, enabled: onResort });
  const skiDays = useQuery({ ...skiDaysQuery, enabled: onResort });
  // the whole lines, for the ski cards' profile, resort sums and frame (v1.4, v1.5); asked
  // for when the first one opens, then kept (a disabled query still hands back what it has)
  const skiLines = useQuery({
    ...skiLinesQuery,
    enabled:
      picked !== null &&
      !["pin", "busStop", "japan"].includes(picked.kind) &&
      // a line outside the valley is in its own prefecture's list
      !(picked.kind === "line" && isJapan(picked.line.resortId)),
  });
  const busMap = useQuery({
    ...busMapQuery,
    enabled: picked?.kind === "busStop",
  });
  const now = useNow(
    picked?.kind === "resort" && picked.resortId === "iwatake" ? 15000 : null,
  ).getTime();
  const { data: report } = useQuery<Report | null>({
    queryKey: ["iwatake-courses"],
    enabled: picked?.kind === "resort" && picked.resortId === "iwatake",
    refetchInterval: 900000,
    staleTime: 900000,
    retry: false,
    queryFn: async () => {
      const response = await fetch("/reports/iwatake");
      return response.ok ? response.json() : null;
    },
  });
  const shown = shownCard(picked, {
    report,
    now,
    lines:
      picked?.kind === "japan" ||
      (picked?.kind === "line" && isJapan(picked.line.resortId))
        ? japan.lines
        : skiLines.data?.features,
    japan: japan.resorts,
    piloting,
  });
  const close = () => setPicked(null);
  const resortOf = (id: string) => resorts?.find((r) => r.id === id);

  function view({ card, lines }: Shown): ReactNode {
    const mappedRuns =
      card.kind === "resort" || card.kind === "japan" ? (
        <MappedRuns
          report={report}
          now={now}
          lines={lines}
          selected={card.band}
          onPick={(band) => {
            setPicked({ ...card, band });
            setFull(false);
          }}
        />
      ) : null;
    switch (card.kind) {
      case "pin":
        return pinCard(card.pin, close);
      case "busStop":
        return (
          <BusStopCard
            stop={card.stop}
            onRoute={
              onBusStop
                ? (from) => {
                    onBusStop(card.stop, from);
                    close();
                  }
                : undefined
            }
            colors={lineColors(busMap.data)}
            onClose={close}
          />
        );
      case "lines":
        return (
          <SkiLinePicker
            lines={card.lines}
            onPick={(line) =>
              setPicked({ kind: "line", line, ring: null, fromCard: true })
            }
            onClose={close}
          />
        );
      case "line":
        return (
          <SkiLineCard
            // a fresh chart for another line: its picked point was on the old one
            key={card.line.id}
            line={card.line}
            full={lines[0]}
            focusOnOpen={card.fromCard}
            resortName={
              (resortOf(card.line.resortId) ?? japanResort(card.line.resortId))
                ?.name.en ?? card.line.resortId
            }
            onResort={() =>
              setPicked({
                kind: isJapan(card.line.resortId) ? "japan" : "resort",
                resortId: card.line.resortId,
                fromCard: true,
              })
            }
            onClose={close}
            onPoint={(ring) =>
              setPicked((p) =>
                p?.kind === "line" && p.line.id === card.line.id
                  ? { ...p, ring }
                  : p,
              )
            }
          />
        );
      case "resort": {
        const resort = resortOf(card.resortId);
        return (
          resort && (
            <ResortCard
              resortId={resort.id}
              name={resort.name}
              website={resort.website}
              stats={resort.stats}
              summary={
                skiLines.data
                  ? resortSummary(lines.map((f) => f.properties))
                  : null
              }
              failed={skiLines.isError}
              weather={weatherByResort.get(resort.id) ?? null}
              snow={snowByResort?.get(resort.id) ?? null}
              profile={profiles.data?.find((p) => p.resortId === resort.id)}
              skiDays={skiDays.data?.find((d) => d.resortId === resort.id)}
              loading={profiles.isLoading || skiDays.isLoading}
              mappedRuns={mappedRuns}
              full={full}
              onFullChange={setFull}
              hotel={<HotelButton place={asPlace(resort)} />}
              mapsLinks={<GoogleMapsLinks coord={asPlace(resort).coord} />}
              save={
                <SaveButton
                  place={asPlace(resort)}
                  className="size-12 rounded-[14px] bg-[#e3edf9] text-xl"
                />
              }
              checkIn={
                <>
                  <StampStatus resortId={resort.id} />
                  <CheckInButton resortId={resort.id} />
                  <ResortSources statsSource={resort.statsSource} />
                </>
              }
              liveCamerasCount={resort.liveCameras?.length ?? 0}
              onOpenCam={() => setPicked({ kind: "cam", resortId: resort.id })}
              onDirections={
                onResortDirections
                  ? () => {
                      onResortDirections(resort.id);
                      close();
                    }
                  : undefined
              }
              focusOnOpen={card.fromCard}
              onClose={close}
            />
          )
        );
      }
      case "japan": {
        const resort = japanResort(card.resortId);
        return (
          resort && (
            <JapanResortCard
              key={resort.id}
              resort={resort}
              snow={japan.snow.data}
              snowFailed={japan.snow.isError && !japan.snow.data}
              onTable={onJapanTable}
              noTable={whyNoTable(resort.id)}
              mappedRuns={mappedRuns}
              full={full}
              onFullChange={setFull}
              save={
                <SaveButton
                  place={{
                    id: `${JAPAN_PREFIX}${resort.id}`,
                    kind: "resort",
                    name: resort.name.en,
                    nameJa: resort.name.ja,
                    coord: resort.coord,
                  }}
                  className="size-12 rounded-[14px] bg-[#e3edf9] text-xl"
                />
              }
              focusOnOpen={card.fromCard}
              onClose={close}
            />
          )
        );
      }
      case "cam": {
        const resort = resortOf(card.resortId);
        return (
          resort && (
            <LiveCamCard
              key={resort.id}
              resort={resort}
              focusOnOpen
              onClose={close}
            />
          )
        );
      }
    }
  }

  return {
    /** what the open card puts on the map; null with none open or while navigating */
    onMap: shown?.onMap ?? null,
    /** the open card, or null */
    view: shown && view(shown),
    dropPin: (coord: Coord, name: string | null, id: string | null = null) =>
      setPicked({ kind: "pin", pin: { coord, name, id } }),
    selectLine: (line: SkiLine) =>
      setPicked({ kind: "line", line, ring: null }),
    /** several lines under one tap: ask which */
    chooseLine: (lines: SkiLine[]) => setPicked({ kind: "lines", lines }),
    /** a tapped resort chip's card, which the trip's rules open */
    openResort: (resortId: string, fromCard = false) =>
      setPicked({ kind: "resort", resortId, fromCard }),
    /** the card of a resort outside the valley */
    openJapan: (resortId: string, fromCard = false) => {
      // another resort's page opens as a half again
      if (picked?.kind !== "japan" || picked.resortId !== resortId)
        setFull(false);
      setPicked({ kind: "japan", resortId, fromCard });
    },
    openCam: (resortId: string) => setPicked({ kind: "cam", resortId }),
    selectBusStop: (stop: BusStopPick) => setPicked({ kind: "busStop", stop }),
    /** a bus stop's card is open (it closes with the bus layer) */
    isBusStop: picked?.kind === "busStop",
    close,
  };
}
