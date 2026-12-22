import { useMemo } from "react";
import { Marker } from "react-map-gl/maplibre";
import { PixelSprite } from "@/components/PixelSprite";
import type { Resort, ResortWeather } from "@/lib/api";
import { WEATHER_SPRITES, worldBadge } from "@/lib/game/sprites";
import { worldNumbers } from "@/lib/game/worlds";
import { useI18n } from "@/lib/i18n";
import { fmtCm, headlineDepth, type ResortSnow } from "@/lib/snow-contract";
import {
  snowMeterBars,
  snowQualityLabel,
  weatherKindOf,
} from "@/lib/weather-ui";

/**
 * Resort map marker: reads snow depth from the frozen ResortSnow contract
 * (same source of truth as ranked list and detail card).
 */
export function ResortMarkers({
  resorts,
  shownResortIds,
  selectedResortId,
  openResortId = null,
  piloting,
  weatherByResort,
  snowByResort,
  onSelectResort,
}: {
  resorts: Resort[];
  shownResortIds?: string[];
  selectedResortId: string | null;
  openResortId?: string | null;
  piloting: boolean;
  weatherByResort?: Map<string, ResortWeather>;
  snowByResort?: Map<string, ResortSnow>;
  onSelectResort: (id: string) => void;
}) {
  const { locale, t } = useI18n();
  const worlds = useMemo(() => worldNumbers(resorts), [resorts]);
  return resorts
    .filter((r) => !shownResortIds || shownResortIds.includes(r.id))
    .map((r) => {
      const point = r.accessPoints[0];
      const selected = r.id === selectedResortId;
      const cardOpen = r.id === openResortId;
      const w = weatherByResort?.get(r.id);
      const s = snowByResort?.get(r.id);
      const surface = snowQualityLabel(w?.snowQuality);
      const quality = surface && (t.snowSurface[surface] ?? surface);
      const depth = headlineDepth(s);
      const bars = snowMeterBars(depth?.cm ?? null);
      const wxKind = weatherKindOf(w?.weatherCode);

      const shortEn = r.name.en
        .replace(/^(ABLE Hakuba |White Resort HAKUBA |Hakuba )/, "")
        .replace(/ Onsen$/, "")
        .replace(/ (Snow Resort|Snow Field|Mountain Resort|Ski Resort.*)$/, "")
        .replace(/ Onsen$/, "");
      const label = locale === "ja" ? r.name.ja : shortEn;

      return (
        <Marker
          key={`${r.id}-${selected || cardOpen ? "sel" : "idle"}`}
          latitude={point.coord.lat}
          longitude={point.coord.lng}
          anchor={selected || cardOpen ? "bottom-right" : "bottom"}
          style={{ zIndex: selected || cardOpen ? 2 : 1 }}
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            if (!piloting) onSelectResort(r.id);
          }}
        >
          <button
            type="button"
            aria-label={locale === "ja" ? r.name.ja : r.name.en}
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
              <span>{label}</span>
            </span>
            {s && !selected && !cardOpen && (
              <span
                data-snow-badge={r.id}
                data-snow-depth-cm={depth?.cm ?? ""}
                data-snow-reported={depth?.reported ?? ""}
                className={`flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium leading-tight ${
                  w?.isOpen === false
                    ? "bg-muted text-muted-foreground"
                    : "bg-sky-100 text-sky-900"
                }`}
              >
                <PixelSprite
                  id={`wx-${wxKind}`}
                  sprite={WEATHER_SPRITES[wxKind]}
                  scale={1.5}
                  alt={wxKind}
                />
                {s.temperatureC != null && (
                  <span className="sr-only">
                    {Math.round(s.temperatureC)}°C
                  </span>
                )}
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
                  <span>
                    {fmtCm(depth?.cm)}
                    {depth && !depth.reported && ` ${t.estShort}`}
                  </span>
                  {depth?.reported && (
                    <span className="sr-only">{t.reportedShort}</span>
                  )}
                </span>
                {quality && <span className="sr-only">· {quality}</span>}
              </span>
            )}
          </button>
        </Marker>
      );
    });
}
