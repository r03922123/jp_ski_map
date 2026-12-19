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
  openResortId = null,
  piloting,
  weatherByResort,
  onSelectResort,
}: {
  resorts: Resort[];
  /** which resorts keep a label; every one when absent (numbers still count them all) */
  shownResortIds?: string[];
  selectedResortId: string | null;
  openResortId?: string | null;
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
      const cardOpen = r.id === openResortId;
      const w = weatherByResort?.get(r.id);
      const quality = snowQualityLabel(w?.snowQuality);
      const bars = snowMeterBars(w?.snowDepthCm);
      const wxKind = weatherKindOf(w?.weatherCode);

      return (
        <Marker
          key={`${r.id}-${selected || cardOpen ? "sel" : "idle"}`}
          latitude={point.coord.lat}
          longitude={point.coord.lng}
          anchor={selected || cardOpen ? "bottom-right" : "bottom"}
          // labels stay readable above the idle hero (z auto), and the chosen world's
          // chip stays above the destination flag on the same spot
          style={{ zIndex: selected || cardOpen ? 2 : 1 }}
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            if (!piloting) onSelectResort(r.id); // navigating: the trip stays
          }}
        >
          <button
            type="button"
            aria-label={r.name.en}
            aria-pressed={selected || cardOpen}
            data-resort-marker={r.id}
            className={`resort-label flex items-center gap-1.5 rounded-full border border-white px-2 py-1.5 text-left text-xs ${
              selected || cardOpen
                ? "bg-primary text-primary-foreground"
                : "bg-card/95 text-card-foreground backdrop-blur-xs"
            }`}
          >
            <span className="flex items-center gap-1 font-semibold leading-tight">
              <PixelSprite
                id={`world-${worlds.get(r.id)}`}
                sprite={worldBadge(worlds.get(r.id) ?? 0)}
                scale={1}
                alt=""
              />
              <span>
                {r.name.en
                  .replace(/^(ABLE Hakuba |White Resort HAKUBA |Hakuba )/, "")
                  .replace(/ Onsen$/, "")
                  .replace(
                    / (Snow Resort|Snow Field|Mountain Resort|Ski Resort.*)$/,
                    "",
                  )
                  .replace(/ Onsen$/, "")}
              </span>
            </span>
            {w && !selected && !cardOpen && (
              <span
                data-snow-badge={r.id}
                className={`flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium leading-tight ${
                  w.isOpen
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
                  <span className="sr-only">{Math.round(w.summitTempC)}°</span>
                )}
                {w.snowDepthCm != null && (
                  <span className="inline-flex items-center gap-0.5 tabular-nums">
                    <span aria-hidden="true" className="hidden">
                      {[1, 2, 3, 4].map((level) => (
                        <span
                          key={level}
                          className={`inline-block w-[2px] ${
                            level <= bars ? "bg-sky-600" : "bg-black/15"
                          }`}
                          style={{ height: `${3 + level * 1.5}px` }}
                        />
                      ))}
                    </span>
                    <span>{w.snowDepthCm}cm</span>
                  </span>
                )}
                {quality && <span className="sr-only">· {quality}</span>}
              </span>
            )}
          </button>
        </Marker>
      );
    });
}
