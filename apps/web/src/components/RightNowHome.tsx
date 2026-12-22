"use client";

import { useQuery } from "@tanstack/react-query";
import { BusFront, Coffee, Home, MountainSnow } from "lucide-react";
import { useMemo, useState } from "react";
import { DepartureRow } from "@/components/DepartureRow";
import { lineColors } from "@/components/map/BusLinesLayer";
import { RankingPanel, SnowOrder } from "@/components/RankingPanel";
import {
  type BusOption,
  busMapQuery,
  type Coord,
  fetchStopLines,
  type Resort,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { busLineColor } from "@/lib/mode-colors";
import { shortResortName } from "@/lib/resort-name";
import type { SavedPlace } from "@/lib/saved-places";
import { DEFAULT_RANK } from "@/lib/url-state";
import { useRanking } from "@/lib/use-lists";
import { useNearbyBuses } from "@/lib/use-nearby-buses";
import { cn } from "@/lib/utils";

/** Fallback origin when geolocation is denied or unavailable: JR Hakuba Station. */
export const HAKUBA_STATION: {
  id: string;
  coord: Coord;
  name: string;
  nameJa: string;
} = {
  id: "stop-jr-hakuba",
  coord: { lat: 36.69568, lng: 137.86327 },
  name: "JR Hakuba Station",
  nameJa: "白馬駅",
};

/** The valley, Jigatake to Cortina, is within 25 km of the station. */
export const isNearHakuba = (c: Coord) =>
  Math.hypot(
    (c.lat - HAKUBA_STATION.coord.lat) * 111.3,
    (c.lng - HAKUBA_STATION.coord.lng) * 89.3,
  ) < 30;

const clockFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function hhmm(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : clockFmt.format(d);
}

function minutesFrom(iso: string, nowMs: number): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  // below 0 only once it has left: a bus leaving this minute is "now"
  return t < nowMs ? -1 : Math.round((t - nowMs) / 60_000);
}

/** A bus that has just left stays on the board, faded, this long. */
const JUST_LEFT_MS = 3 * 60_000;

export function RightNowHome({
  origin,
  usingFallback,
  resorts,
  myHotel,
  onSelectResort,
  onOpenBus,
  onOpenSkiToday,
  onOpenFoodNearby,
  onOpenMyHotel,
  onPickDeparture,
}: {
  origin: Coord;
  usingFallback: boolean;
  resorts: Resort[];
  myHotel: SavedPlace | null;
  onSelectResort: (resortId: string) => void;
  onOpenBus: () => void;
  onOpenSkiToday: () => void;
  onOpenFoodNearby: () => void;
  onOpenMyHotel: () => void;
  onPickDeparture?: (option: BusOption) => void;
}) {
  const { locale, t } = useI18n();
  const {
    buses: busQuery,
    departAt,
    nowMs,
  } = useNearbyBuses(origin, usingFallback ? HAKUBA_STATION.name : null);
  const [rankOptions, setRankOptions] = useState(DEFAULT_RANK);
  const { ranking, rankingState } = useRanking("walk", origin, rankOptions);

  const busMap = useQuery(busMapQuery);
  const colors = useMemo(() => lineColors(busMap.data), [busMap.data]);

  // Fallback when /api/bus/options is unavailable (e.g. Valhalla offline):
  // find the nearest bus stop directly from /api/bus/map and fetch its stop lines.
  const nearestStopFromMap = useMemo(() => {
    const feats = busMap.data?.features ?? [];
    let best: { stopId: string; name: string; distM: number } | null = null;
    for (const f of feats) {
      const geom = f.geometry as { type: string; coordinates?: number[] };
      const props = f.properties as { stopId?: string; name?: string };
      if (
        geom.type !== "Point" ||
        !Array.isArray(geom.coordinates) ||
        !props.stopId ||
        !props.name
      )
        continue;
      const [lng, lat] = geom.coordinates;
      const dLat = (lat - origin.lat) * 111_320;
      const dLng =
        (lng - origin.lng) * 111_320 * Math.cos((origin.lat * Math.PI) / 180);
      const distM = Math.hypot(dLat, dLng);
      if (!best || distM < best.distM) {
        best = { stopId: props.stopId, name: props.name, distM };
      }
    }
    return best;
  }, [busMap.data, origin.lat, origin.lng]);

  const stopLinesFallback = useQuery({
    queryKey: ["right-now-stop-lines", nearestStopFromMap?.stopId, departAt],
    queryFn: () =>
      fetchStopLines(
        nearestStopFromMap?.stopId ?? "stop-jr-hakuba-station",
        `${departAt}:00+09:00`,
      ),
    enabled: departAt !== "" && busQuery.isError && nearestStopFromMap !== null,
    staleTime: 60_000,
    retry: false,
  });

  type Departure = {
    key: string;
    routeId: string;
    destName: string;
    departsIso: string;
    hhmmLabel: string;
    option?: BusOption;
  };

  // Flatten and sort next departures from the nearest boarding stop
  const { nearestStopName, nearestWalkMin, departures } = useMemo(() => {
    const left = (iso: string) => Date.parse(iso) < nowMs;
    const data = busQuery.data;
    if (data && data.status === "ok") {
      const all: BusOption[] = data.resorts
        .flatMap((r) => r.options)
        .filter((o) => Date.parse(o.departsAt) >= nowMs - JUST_LEFT_MS);
      if (all.length > 0) {
        const sortedByWalk = [...all].sort((a, b) => a.walkS - b.walkS);
        const nearest = sortedByWalk[0];
        const fromNearest = all
          .filter((o) => o.boardStopId === nearest.boardStopId)
          .sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt));
        const unique: Departure[] = [];
        const seen = new Set<string>();
        for (const o of fromNearest) {
          const key = `${o.routeId}-${o.trip}-${o.departsAt}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const resort = o.resortId
            ? resorts.find((r) => r.id === o.resortId)
            : undefined;
          unique.push({
            key,
            routeId: o.routeId,
            destName: resort
              ? shortResortName(resort.name, locale)
              : (o.resortId ?? o.boardStopName),
            departsIso: o.departsAt,
            hhmmLabel: hhmm(o.departsAt),
            option: o,
          });
          if (unique.filter((d) => !left(d.departsIso)).length >= 3) break;
        }
        return {
          nearestStopName: nearest.boardStopName,
          nearestWalkMin: Math.max(1, Math.round(nearest.walkS / 60)),
          departures: unique,
        };
      }
    }

    // Fallback from stop-lines endpoint (no Valhalla required)
    if (stopLinesFallback.data && nearestStopFromMap) {
      const ymd = departAt.slice(0, 10);
      const rows: Departure[] = [];
      for (const line of stopLinesFallback.data.lines) {
        if (line.rule === "alight_only") continue;
        for (const timeStr of line.nextTimes) {
          const iso = `${ymd}T${timeStr}:00+09:00`;
          if (Date.parse(iso) < nowMs) continue;
          rows.push({
            key: `${line.routeId}-${line.toward}-${timeStr}`,
            routeId: line.routeId,
            destName: line.toward,
            departsIso: iso,
            hhmmLabel: timeStr,
          });
        }
      }
      rows.sort((a, b) => Date.parse(a.departsIso) - Date.parse(b.departsIso));
      return {
        nearestStopName: nearestStopFromMap.name,
        nearestWalkMin: Math.max(1, Math.round(nearestStopFromMap.distM / 75)),
        departures: rows.slice(0, 3),
      };
    }

    return {
      nearestStopName: nearestStopFromMap?.name ?? null,
      nearestWalkMin: nearestStopFromMap
        ? Math.max(1, Math.round(nearestStopFromMap.distM / 75))
        : null,
      departures: [] as Departure[],
    };
  }, [
    busQuery.data,
    stopLinesFallback.data,
    nearestStopFromMap,
    departAt,
    nowMs,
    resorts,
    locale,
  ]);

  const next = departures.findIndex((d) => Date.parse(d.departsIso) >= nowMs);
  // phones: how far the sheet is up decides what shows (peek, half, full)
  const HALF_ONLY =
    "max-md:group-data-[state=low]/sheet:hidden max-md:group-data-[state=expanded]/sheet:hidden";
  const FULL_ONLY =
    "max-md:group-data-[state=low]/sheet:hidden max-md:group-data-[state=collapsed]/sheet:hidden";

  return (
    <div data-right-now-home className="flex flex-col gap-3 text-ink">
      <section aria-label={t.nextDepartures} data-right-now-departures>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="m-0 min-w-0 truncate text-[17px] leading-tight font-bold">
            {nearestStopName ??
              (locale === "ja" ? HAKUBA_STATION.nameJa : HAKUBA_STATION.name)}
          </h2>
          {nearestWalkMin != null && (
            <span className="shrink-0 text-[13px] text-mute">
              {t.walkMin(nearestWalkMin)}
            </span>
          )}
        </div>
        <p className={cn("m-0 text-xs text-mute", HALF_ONLY)}>
          {usingFallback ? t.fallbackOriginNote : t.nearYou}
        </p>

        {busQuery.isPending || stopLinesFallback.isLoading ? (
          // three rows' height, so nothing below jumps when they come
          <p className="m-0 flex h-14 items-center text-sm text-mute group-data-[state=collapsed]/sheet:h-42">
            {t.loadingDepartures}
          </p>
        ) : next === -1 ? (
          <p className="m-0 flex h-14 items-center text-sm text-mute">
            {t.noUpcomingBuses}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {departures.map((dep, i) => (
              <li key={dep.key} className={cn(i !== next && HALF_ONLY)}>
                <DepartureRow
                  minutes={minutesFrom(dep.departsIso, nowMs)}
                  clock={dep.hhmmLabel}
                  line={dep.routeId.toUpperCase()}
                  lineColor={busLineColor(dep.routeId, colors)}
                  to={dep.destName}
                  onClick={() =>
                    dep.option && onPickDeparture
                      ? onPickDeparture(dep.option)
                      : onOpenBus()
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <fieldset
        aria-label={t.rightNowTitle}
        // min-w-0: a fieldset is otherwise as wide as its longest chip (a hotel name)
        className={cn(
          "m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0 pb-0.5",
          HALF_ONLY,
        )}
      >
        <button
          type="button"
          onClick={onOpenSkiToday}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90"
        >
          <MountainSnow size={14} aria-hidden />
          {t.chipSkiToday}
        </button>
        <button
          type="button"
          onClick={onOpenBus}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-900 hover:bg-teal-100"
        >
          <BusFront size={14} aria-hidden />
          {t.chipNextBus}
        </button>
        <button
          type="button"
          onClick={onOpenFoodNearby}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <Coffee size={14} aria-hidden />
          {t.chipFoodNearby}
        </button>
        <button
          type="button"
          onClick={onOpenMyHotel}
          title={myHotel ? myHotel.name : t.myHotelNotSet}
          className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <Home size={14} aria-hidden className="shrink-0" />
          <span className="truncate">
            {myHotel ? myHotel.name : t.chipMyHotel}
          </span>
        </button>
      </fieldset>

      <section
        aria-label={t.todaysSnow}
        data-right-now-snow
        className={cn("flex flex-col gap-2", FULL_ONLY)}
      >
        <h2 className="m-0 text-[17px] leading-tight font-bold">
          {t.todaysSnow}
        </h2>
        {rankingState.status === "error" ? (
          <SnowOrder resorts={resorts} onSelectResort={onSelectResort} />
        ) : (
          <RankingPanel
            options={rankOptions}
            onOptionsChange={setRankOptions}
            ranking={rankingState}
            fetching={ranking.isFetching}
            selectedResortId={null}
            onSelectResort={onSelectResort}
            origin={origin}
            originName={usingFallback ? HAKUBA_STATION.name : null}
          />
        )}
      </section>
    </div>
  );
}
