import { Marker } from "react-map-gl/maplibre";
import type { Resort, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import { fmtCm, type ResortSnow } from "@/lib/snow-contract";

/**
 * A resort on the map: its name and the depth it reports, nothing else. A closed one is grey
 * with a dot.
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
  return resorts
    .filter((r) => !shownResortIds || shownResortIds.includes(r.id))
    .map((r) => {
      const point = r.accessPoints[0];
      const selected = r.id === selectedResortId;
      const cardOpen = r.id === openResortId;
      const w = weatherByResort?.get(r.id);
      const s = snowByResort?.get(r.id);
      const closed = w?.isOpen === false;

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
            data-closed={closed || undefined}
            className={`resort-label flex items-center gap-1.5 rounded-full border border-white px-2.5 py-1.5 text-left text-[13px] ${
              selected || cardOpen
                ? "bg-primary text-primary-foreground"
                : closed
                  ? "bg-[#e4e8ee] text-[#3a475c]"
                  : "bg-card text-ink"
            }`}
          >
            {closed && (
              <>
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-[#8390a3]"
                />
                <span className="sr-only">{t.closedNow}</span>
              </>
            )}
            <span className="font-semibold leading-tight">
              {shortResortName(r.name, locale)}
            </span>
            {/* one number, and only one the resort reported: a model's depth has its label
                on the resort's page, where there is room for it */}
            {s && !selected && !cardOpen && (
              <span
                data-snow-badge={r.id}
                data-snow-depth-cm={s.reportedDepthCm ?? ""}
                className="font-bold leading-tight tabular-nums"
              >
                <span className="sr-only">{t.snowReportedDepth} </span>
                {fmtCm(s.reportedDepthCm)}
              </span>
            )}
          </button>
        </Marker>
      );
    });
}
