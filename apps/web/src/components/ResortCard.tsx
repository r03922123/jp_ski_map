"use client";

import { CornerUpRight, Video } from "lucide-react";
import type { ReactNode } from "react";
import { MapCard } from "@/components/MapCard";
import { PixelSprite } from "@/components/PixelSprite";
import type { ResortWeather } from "@/lib/api";
import { WEATHER_SPRITES } from "@/lib/game/sprites";
import { liftsText, type ResortSummary } from "@/lib/ski-stats";
import { snowQualityLabel, weatherKindOf } from "@/lib/weather-ui";

/**
 * A resort as OpenSkiMap's ski-area panel shows it (SPEC-ski-runs v1.4): its vertical,
 * downhill km split by difficulty and lifts by type, all summed from the resort's lines
 * in the snapshot, so the card matches what the map draws.
 */
export function ResortCard({
  name,
  website,
  summary,
  failed,
  weather = null,
  liveCamerasCount = 0,
  onOpenCam,
  onDirections,
  onClose,
  focusOnOpen,
}: {
  name: { en: string; ja: string };
  website: string;
  /** null until the lines have loaded */
  summary: ResortSummary | null;
  /** the lines could not be loaded */
  failed: boolean;
  weather?: ResortWeather | null;
  liveCamerasCount?: number;
  onOpenCam?: () => void;
  onDirections?: () => void;
  onClose: () => void;
  focusOnOpen?: boolean;
}) {
  const host = new URL(website).hostname.replace(/^www\./, "");
  const wxKind = weather ? weatherKindOf(weather.weatherCode) : null;
  const quality = snowQualityLabel(weather?.snowQuality);
  const temps = [
    weather?.summitTempC != null
      ? `Summit ${Math.round(weather.summitTempC)}°C`
      : null,
    weather?.baseTempC != null
      ? `Base ${Math.round(weather.baseTempC)}°C`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const snowParts = [
    weather?.snowDepthCm != null ? `${weather.snowDepthCm} cm reported` : null,
    quality,
    weather?.snowfallNext24HCm != null && weather.snowfallNext24HCm > 0
      ? `+${weather.snowfallNext24HCm} cm / 24h`
      : null,
  ].filter(Boolean);
  return (
    <MapCard
      title={name.en}
      subtitle={name.ja}
      onClose={onClose}
      focusOnOpen={focusOnOpen}
    >
      {weather && (
        <div
          data-resort-weather
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/60 px-3 py-2 text-xs"
        >
          {wxKind && (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <PixelSprite
                id={`card-wx-${wxKind}`}
                sprite={WEATHER_SPRITES[wxKind]}
                scale={1.5}
                alt={wxKind}
              />
              <span>{temps || "Weather"}</span>
            </span>
          )}
          {snowParts.length > 0 && (
            <span className="text-foreground tabular-nums">
              {snowParts.join(" · ")}
            </span>
          )}
          {weather.windSpeedMs != null && (
            <span className="text-muted-foreground tabular-nums">
              Wind {Math.round(weather.windSpeedMs)} m/s
            </span>
          )}
          {weather.asOf && (
            <time className="text-muted-foreground" dateTime={weather.asOf}>
              Updated{" "}
              {new Date(weather.asOf).toLocaleString("en-GB", {
                timeZone: "Asia/Tokyo",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              JST
            </time>
          )}
          {weather.isOpen !== null && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                weather.isOpen
                  ? "bg-sky-100 text-sky-900"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {weather.isOpen ? "Open" : "Closed"}
            </span>
          )}
        </div>
      )}
      {summary ? (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {summary.verticalM !== null && (
            <Row label="Vertical">
              {`${summary.verticalM} m (${summary.lowM}–${summary.highM} m)`}
            </Row>
          )}
          <Row label="Downhill runs">
            {`${summary.totalRunKm.toFixed(1)} km`}
            <span
              aria-hidden="true"
              className="mt-1 mb-0.5 flex h-2 overflow-hidden rounded-full"
            >
              {summary.runKmByColour.map((b) => (
                <span
                  key={b.label}
                  style={{
                    width: `${(b.km / summary.totalRunKm) * 100}%`,
                    background: b.colour,
                  }}
                />
              ))}
            </span>
            <span className="sr-only">
              {summary.runKmByColour
                .map((b) => `${b.label} ${b.km.toFixed(1)} km`)
                .join(", ")}
            </span>
          </Row>
          {summary.liftsByType.length > 0 && (
            <Row label="Lifts">{liftsText(summary.liftsByType)}</Row>
          )}
        </dl>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {failed
            ? "Couldn't load the runs and lifts."
            : "Loading runs and lifts…"}
        </p>
      )}
      {(onDirections || (liveCamerasCount > 0 && onOpenCam)) && (
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5">
          {onDirections && (
            <button
              type="button"
              onClick={onDirections}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <CornerUpRight aria-hidden="true" className="size-4" />
              Directions
            </button>
          )}
          {liveCamerasCount > 0 && onOpenCam && (
            <button
              type="button"
              onClick={onOpenCam}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border bg-background px-4 text-sm font-medium text-primary hover:bg-muted"
            >
              <Video size={16} aria-hidden />
              <span>Live Cams ({liveCamerasCount})</span>
            </button>
          )}
        </div>
      )}
      <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <a
          href={website}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-primary underline underline-offset-2"
        >
          {host}
        </a>
        {summary && <span>Measured from OpenSkiMap&apos;s runs and lifts</span>}
      </p>
    </MapCard>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 flex flex-col tabular-nums">{children}</dd>
    </div>
  );
}
