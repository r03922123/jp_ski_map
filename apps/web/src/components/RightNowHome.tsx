"use client";

import { useQuery } from "@tanstack/react-query";
import { BusFront, Coffee, Home, MountainSnow } from "lucide-react";
import { useMemo } from "react";
import { lineColors } from "@/components/map/BusLinesLayer";
import {
  type BusOption,
  busMapQuery,
  type Coord,
  fetchBusOptions,
  fetchStopLines,
  type Resort,
  weatherQuery,
} from "@/lib/api";
import { nowInHakuba } from "@/lib/depart-at";
import { useI18n } from "@/lib/i18n";
import { busLineColor, MODE_COLORS } from "@/lib/mode-colors";
import type { SavedPlace } from "@/lib/saved-places";
import {
  fmtCm,
  formatSnowAsOf,
  headlineDepth,
  sourceLabel,
  useResortSnow,
} from "@/lib/snow-contract";
import { useNow } from "@/lib/use-now";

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
  return Math.max(0, Math.round((t - nowMs) / 60_000));
}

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
  const now = useNow(30_000);
  const nowMs = now.getTime(); // the epoch until the clock is read after mount
  // asked again every five minutes, so a screen left open keeps finding later buses
  const departAt =
    nowMs > 0
      ? nowInHakuba(new Date(Math.floor(nowMs / 300_000) * 300_000))
      : "";

  const busMap = useQuery(busMapQuery);
  const colors = useMemo(() => lineColors(busMap.data), [busMap.data]);
  const weather = useQuery(weatherQuery);
  const { items: snowItems } = useResortSnow();

  const busQuery = useQuery({
    queryKey: ["right-now-bus", origin.lat, origin.lng, departAt],
    queryFn: () =>
      fetchBusOptions(
        origin,
        departAt,
        usingFallback ? HAKUBA_STATION.name : null,
        false,
      ),
    enabled: departAt !== "",
    // the last answer stays up while the next loads, but never another start's
    placeholderData: (last, query) =>
      query?.queryKey[1] === origin.lat && query.queryKey[2] === origin.lng
        ? last
        : undefined,
    staleTime: 60_000,
    retry: false,
  });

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

  type DepartureRow = {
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
        const unique: DepartureRow[] = [];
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
              ? locale === "ja"
                ? resort.name.ja
                : resort.name.en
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
      const rows: DepartureRow[] = [];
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
      departures: [] as DepartureRow[],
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

  const resortById = useMemo(
    () => new Map(resorts.map((r) => [r.id, r])),
    [resorts],
  );
  const weatherById = useMemo(
    () => new Map(weather.data?.resorts.map((w) => [w.resortId, w]) ?? []),
    [weather.data],
  );

  const topSnowResorts = useMemo(() => {
    return [...snowItems]
      .filter((s) => resortById.has(s.resortId))
      .sort((a, b) => {
        const newDiff = (b.newSnowCm ?? -1) - (a.newSnowCm ?? -1);
        if (newDiff !== 0) return newDiff;
        return (headlineDepth(b)?.cm ?? -1) - (headlineDepth(a)?.cm ?? -1);
      })
      .slice(0, 4);
  }, [snowItems, resortById]);

  return (
    <div data-right-now-home className="flex flex-col gap-3">
      {/* Quick-action chips (visible in peek / half / full) */}
      <fieldset
        aria-label={t.rightNowTitle}
        // min-w-0: a fieldset is otherwise as wide as its longest chip (a hotel name)
        className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0 pb-0.5"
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

      {/* Nearest stop + next 3 departures leading with minutes-from-now (Transit pattern) */}
      <section
        aria-label={t.nextDepartures}
        data-right-now-departures
        className="rounded-xl border bg-card p-2.5 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {usingFallback ? t.nearHakubaStation : t.nearYou} ·{" "}
              {t.nearestStop}
            </p>
            <h2 className="truncate text-sm font-bold">
              {nearestStopName ??
                (locale === "ja" ? HAKUBA_STATION.nameJa : HAKUBA_STATION.name)}
            </h2>
          </div>
          {nearestWalkMin != null && (
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${MODE_COLORS.walk.softBg}`}
            >
              🚶 {t.walkMin(nearestWalkMin)}
            </span>
          )}
        </div>
        {usingFallback && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t.fallbackOriginNote}
          </p>
        )}

        {busQuery.isPending || stopLinesFallback.isLoading ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {t.loadingDepartures}
          </p>
        ) : departures.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {t.noUpcomingBuses}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col divide-y">
            {departures.map((dep) => {
              const mins = minutesFrom(dep.departsIso, nowMs);
              const lineHex = busLineColor(dep.routeId, colors);
              return (
                <li key={dep.key} className="py-1.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() =>
                      dep.option && onPickDeparture
                        ? onPickDeparture(dep.option)
                        : onOpenBus()
                    }
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left hover:bg-muted"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold text-white"
                        style={{ backgroundColor: lineHex }}
                      >
                        {dep.routeId.toUpperCase()}
                      </span>
                      <span className="truncate text-sm font-medium">
                        {dep.destName}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end tabular-nums">
                      <span
                        data-departure-mins
                        className="text-sm font-bold text-teal-800"
                      >
                        {t.inMinutes(mins)}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {dep.hhmmLabel}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Today's resort snow snapshot (from frozen ResortSnow contract) */}
      {topSnowResorts.length > 0 && (
        <section
          aria-label={t.todaysSnow}
          data-right-now-snow
          className="rounded-xl border bg-card p-2.5 shadow-xs"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {t.topResortsBySnow}
            </h2>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t.snowNew24h}: {sourceLabel(topSnowResorts[0].newSnowSource, t)}
          </p>
          <ul className="mt-1.5 flex flex-col divide-y">
            {topSnowResorts.map((s) => {
              const resort = resortById.get(s.resortId);
              if (!resort) return null;
              const w = weatherById.get(s.resortId);
              const depth = headlineDepth(s);
              const name = locale === "ja" ? resort.name.ja : resort.name.en;
              return (
                <li key={s.resortId} className="py-1.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    data-snapshot-resort={s.resortId}
                    onClick={() => onSelectResort(s.resortId)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left hover:bg-muted"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium">
                        {name}
                      </span>
                      {depth && (
                        <time
                          dateTime={s.asOf}
                          className="text-[11px] text-muted-foreground"
                        >
                          {formatSnowAsOf(s.asOf, locale)} JST
                        </time>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                      <span className="font-semibold text-sky-900">
                        +{fmtCm(s.newSnowCm)}
                      </span>
                      <span className="text-muted-foreground">
                        {fmtCm(depth?.cm)}
                        {depth &&
                          ` ${depth.reported ? t.reportedShort : t.estShort}`}
                      </span>
                      {w?.isOpen != null && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            w.isOpen
                              ? "bg-sky-100 text-sky-900"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {w.isOpen ? t.openNow : t.closedNow}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
