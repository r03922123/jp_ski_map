"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { DepartureRow } from "@/components/DepartureRow";
import { lineColors } from "@/components/map/BusLinesLayer";
import { SnowToday, useSnowTitle } from "@/components/SnowToday";
import {
  type BusOption,
  busMapQuery,
  type Coord,
  fetchStopLines,
  type Resort,
} from "@/lib/api";
import { dayAfter, nowInHakuba } from "@/lib/depart-at";
import { useI18n } from "@/lib/i18n";
import { busLineColor } from "@/lib/mode-colors";
import { shortResortName } from "@/lib/resort-name";
import { nextRides, useNearbyBuses } from "@/lib/use-nearby-buses";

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

const dayFmt = {
  en: new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    month: "short",
    day: "numeric",
  }),
  ja: new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "short",
    day: "numeric",
  }),
};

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

export function RightNowHome({
  origin,
  from,
  resorts,
  onSelectResort,
  onOpenBus,
  onPickDeparture,
}: {
  origin: Coord;
  /** what the origin is; the station stands in where neither of the others is known */
  from: "here" | "hotel" | "station";
  resorts: Resort[];
  onSelectResort: (resortId: string) => void;
  onOpenBus: () => void;
  onPickDeparture?: (option: BusOption) => void;
}) {
  const { locale, t } = useI18n();
  const snowTitle = useSnowTitle();
  const {
    buses: busQuery,
    departAt,
    nowMs,
  } = useNearbyBuses(origin, from === "station" ? HAKUBA_STATION.name : null);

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
    const data = busQuery.data;
    if (data && data.status === "ok") {
      const all: BusOption[] = data.resorts
        .flatMap((r) => r.options)
        .filter((o) => Date.parse(o.departsAt) >= nowMs);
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
          if (unique.length >= 3) break;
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

  // the board behind "All buses" has the rest
  const next = departures[0];
  // after the last one the API names the next service day's first
  const first = next ? null : (busQuery.data?.nextFirstBus ?? null);
  const firstAt = first && new Date(first.departsAt);
  const isTomorrow =
    firstAt &&
    nowInHakuba(firstAt).slice(0, 10) ===
      dayAfter(nowInHakuba(new Date(nowMs)).slice(0, 10));

  return (
    <div data-right-now-home className="flex flex-col gap-4 text-ink">
      <section aria-label={t.nextDepartures} data-right-now-departures>
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 min-w-0 truncate text-[17px] leading-tight font-bold">
            {nearestStopName ??
              (locale === "ja" ? HAKUBA_STATION.nameJa : HAKUBA_STATION.name)}
          </h2>
          <button
            type="button"
            onClick={onOpenBus}
            // drawn 24 px high, touched 44
            className="relative inline-flex min-h-6! shrink-0 items-center text-[13px] font-semibold text-primary before:absolute before:inset-x-0 before:-inset-y-2.5"
          >
            {t.allBuses}
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
        <p className="m-0 text-xs text-mute">
          {[
            nearestWalkMin !== null && t.walkMin(nearestWalkMin),
            t.startsFrom[from],
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {busQuery.isPending || stopLinesFallback.isLoading ? (
          // the row's height, so nothing below jumps when it comes
          <p className="m-0 flex h-14 items-center text-sm text-mute">
            {t.loadingDepartures}
          </p>
        ) : !next ? (
          <p className="m-0 flex min-h-14 items-center text-sm text-mute">
            {first && firstAt
              ? t.firstBus(
                  isTomorrow ? null : dayFmt[locale].format(firstAt),
                  hhmm(first.departsAt),
                  first.routeId.toUpperCase(),
                  first.boardStopName,
                )
              : t.noUpcomingBuses}
          </p>
        ) : (
          <DepartureRow
            minutes={minutesFrom(next.departsIso, nowMs)}
            clock={next.hhmmLabel}
            line={next.routeId.toUpperCase()}
            lineColor={busLineColor(next.routeId, colors)}
            to={next.destName}
            onClick={() =>
              next.option && onPickDeparture
                ? onPickDeparture(next.option)
                : onOpenBus()
            }
          />
        )}
      </section>

      <section
        aria-label={snowTitle}
        data-right-now-snow
        className="flex flex-col gap-1 max-md:group-data-[state=low]/sheet:hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 min-w-0 text-[17px] leading-tight font-bold">
            {snowTitle}
          </h2>
          {/* a whole page load: that page keeps no map or trip of this one */}
          <a
            href="/today"
            data-brief-link
            // drawn 24 px high, touched 44, as All buses
            className="relative inline-flex min-h-6 shrink-0 items-center text-[13px] font-semibold text-primary before:absolute before:inset-x-0 before:-inset-y-2.5"
          >
            {t.morningBrief}
            <ChevronRight size={16} aria-hidden />
          </a>
        </div>
        <SnowToday
          resorts={resorts}
          rides={nextRides(busQuery.data, nowMs)}
          ridesWaiting={busQuery.isPending}
          onSelect={onSelectResort}
        />
      </section>
    </div>
  );
}
