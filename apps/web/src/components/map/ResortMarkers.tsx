import { useMemo } from "react";
import { Marker } from "react-map-gl/maplibre";
import { PixelSprite } from "@/components/PixelSprite";
import type { Resort, ResortWeather } from "@/lib/api";
import { WEATHER_SPRITES, worldBadge } from "@/lib/game/sprites";
import { worldNumbers } from "@/lib/game/worlds";
import {
  snowMeterBars,
  snowQualityLabel,
  weatherKindOf,
} from "@/lib/weather-ui";

/** A chip per resort with its world badge, pixel weather sprite, snow gauge, and English snow quality. */
export function ResortMarkers({
  resorts,
  shownResortIds,
  selectedResortId,
  piloting,
  weatherByResort,
  onSelectResort,
}: {
  resorts: Resort[];
  /** which resorts keep a label; every one when absent (numbers still count them all) */
  shownResortIds?: string[];
  selectedResortId: string | null;
  piloting: boolean;
  weatherByResort?: Map<string, ResortWeather>;
  onSelectResort: (id: string) => void;
}) {
  const worlds = useMemo(() => worldNumbers(resorts), [resorts]);
  return resorts
    .filter((r) => !shownResortIds || shownResortIds.includes(r.id))
    .map((r) => {
      const point = r.accessPoints[0];
      const selected = r.id === selectedResortId;
      const w = weatherByResort?.get(r.id);
      const quality = snowQualityLabel(w?.snowQuality);
      const bars = snowMeterBars(w?.snowDepthCm);
      const wxKind = weatherKindOf(w?.weatherCode);

      return (
        <Marker
          key={r.id}
          latitude={point.coord.lat}
          longitude={point.coord.lng}
          anchor="bottom"
          // labels stay readable above the idle hero (z auto), and the chosen world's
          // chip stays above the destination flag on the same spot
          style={{ zIndex: selected ? 2 : 1 }}
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            if (!piloting) onSelectResort(r.id); // navigating: the trip stays
          }}
        >
          <button
            type="button"
            aria-label={r.name.en}
            aria-pressed={selected}
            data-resort-marker={r.id}
            className={`flex items-center gap-1 rounded-full border border-white py-0.5 pr-2 pl-0.5 text-xs shadow-[0_1px_3px_rgb(60_64_67/0.45)] ${
              selected
                ? "bg-primary text-primary-foreground"
                : "bg-card text-card-foreground"
            }`}
          >
            <PixelSprite
              id={`world-${worlds.get(r.id)}`}
              sprite={worldBadge(worlds.get(r.id) ?? 0)}
              scale={1}
              alt=""
            />
            <span>
              {r.name.en.replace(
                / (Snow Resort|Snow Field|Mountain Resort|Ski Resort.*)$/,
                "",
              )}
            </span>
            {w && (
              <span
                data-snow-badge={r.id}
                className={`ml-0.5 flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium ${
                  selected
                    ? "bg-white/20 text-primary-foreground"
                    : w.isOpen
                      ? "bg-sky-100 text-sky-900"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                <PixelSprite
                  id={`wx-${wxKind}`}
                  sprite={WEATHER_SPRITES[wxKind]}
                  scale={1.5}
                  alt={wxKind}
                />
                {w.summitTempC != null && (
                  <span>{Math.round(w.summitTempC)}°</span>
                )}
                {w.snowDepthCm != null && (
                  <span className="inline-flex items-center gap-0.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex items-end gap-px"
                    >
                      {[1, 2, 3, 4].map((level) => (
                        <span
                          key={level}
                          className={`inline-block w-[2px] ${
                            level <= bars
                              ? selected
                                ? "bg-primary-foreground"
                                : "bg-sky-600"
                              : "bg-black/15"
                          }`}
                          style={{ height: `${3 + level * 1.5}px` }}
                        />
                      ))}
                    </span>
                    <span>{w.snowDepthCm}cm</span>
                  </span>
                )}
                {quality && <span>· {quality}</span>}
              </span>
            )}
          </button>
        </Marker>
      );
    });
}
