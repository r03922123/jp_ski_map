import { Marker } from "react-map-gl/maplibre";
import { NewSnow, useNewSnowName } from "@/components/NewSnow";
import { fmtForecast } from "@/components/SkiDayStrip";
import type { Resort, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { currentLifts, useLiftClock } from "@/lib/lift-lines";
import type { Projection } from "@/lib/projection";
import { shortResortName } from "@/lib/resort-name";
import type { SnowAhead } from "@/lib/snow-ahead";
import { fmtCm, headlineNewSnow, type ResortSnow } from "@/lib/snow-contract";
import { isStale, readSource, sourceTime } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { span } from "@/lib/valley-now";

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
  snowWaiting = false,
  onTable = false,
  projection = null,
  snowAhead = null,
  onSelectResort,
}: {
  resorts: Resort[];
  shownResortIds?: string[];
  selectedResortId: string | null;
  openResortId?: string | null;
  piloting: boolean;
  weatherByResort?: Map<string, ResortWeather>;
  snowByResort?: Map<string, ResortSnow>;
  /** No snow answer yet: a label comes with its number (globals.css), not before it. */
  snowWaiting?: boolean;
  /** Pinned to the model by a beam of light (globals.css) instead of beside its point. */
  onTable?: boolean;
  /** The number on a label is what the table shows: new snow or lifts, else the depth. */
  projection?: Projection | null;
  /** the ski day to come whose snow is projected, instead of the past 24 hours */
  snowAhead?: SnowAhead | null;
  onSelectResort: (id: string) => void;
}) {
  const { locale, t } = useI18n();
  const newSnowName = useNewSnowName();
  const clock = useLiftClock(snowByResort?.values());
  const now = useNow(60_000);
  return resorts
    .filter((r) => !shownResortIds || shownResortIds.includes(r.id))
    .map((r) => {
      const point = r.accessPoints[0];
      const selected = r.id === selectedResortId;
      const cardOpen = r.id === openResortId;
      const w = weatherByResort?.get(r.id);
      const s = snowByResort?.get(r.id);
      const lifts = currentLifts(s?.lifts, clock);
      const closed = w?.isOpen === false;
      const fresh = headlineNewSnow(s);
      // where the number shown is from, and when: the same time as in the list and on the page
      const [from, at] =
        projection === "snow"
          ? [s?.newSnowSource, s?.newSnowAsOf]
          : projection === "lifts"
            ? [lifts?.source, lifts?.asOf]
            : projection === "air"
              ? [s?.temperatureSource, s?.temperatureAsOf]
              : [s?.source, s?.asOf];
      const read = readSource(from);
      const ahead = projection === "snow" ? snowAhead : null;
      const provenance =
        read && at && !ahead
          ? `${{ reported: read.checkedOnly ? t.kindChecked : t.kindUpdated, model: t.kindModel, forecast: t.kindForecast }[read.kind]} · ${read.provider} · ${sourceTime(at, now, locale)}`
          : undefined;
      const projected = ahead
        ? {
            name: t.forecastFor(ahead.date),
            value: fmtForecast(ahead.byResort.get(r.id) ?? null, t.estShort),
          }
        : projection === "snow"
          ? {
              name: newSnowName(s),
              value: `${fmtCm(fresh?.cm)}${fresh?.reported === false ? ` ${t.estShort}` : ""}`,
            }
          : projection === "lifts"
            ? {
                name: t.liftsRunning,
                value: lifts ? `${lifts.open}/${lifts.total}` : "—",
              }
            : projection === "air"
              ? {
                  name: t.summitTemps,
                  value:
                    s?.temperatureC == null
                      ? "—"
                      : `${span({ low: s.temperatureC, high: s.temperatureC })}°`,
                }
              : null;

      return (
        <Marker
          key={`${r.id}-${selected || cardOpen ? "sel" : "idle"}`}
          latitude={point.coord.lat}
          longitude={point.coord.lng}
          anchor={
            (selected || cardOpen) && !onTable ? "bottom-right" : "bottom"
          }
          // on the table use-table-stage.ts stacks them: a render must not undo that mid-press
          style={onTable ? undefined : { zIndex: selected || cardOpen ? 2 : 1 }}
          onClick={(e) => {
            e.originalEvent.stopPropagation();
            if (!piloting) onSelectResort(r.id);
          }}
        >
          <button
            type="button"
            title={provenance}
            data-as-of={ahead ? ahead.from[0]?.at : at}
            // all it shows, in words: a label replaces the text inside
            aria-label={[
              locale === "ja" ? r.name.ja : r.name.en,
              closed && t.closedNow,
              s && `${t.snowReportedDepth} ${fmtCm(s.reportedDepthCm)}`,
              projected && `${projected.name} ${projected.value}`,
              provenance,
            ]
              .filter(Boolean)
              .join(", ")}
            aria-pressed={selected || cardOpen}
            data-resort-marker={r.id}
            data-closed={closed || undefined}
            data-waiting={(snowByResort && !s && snowWaiting) || undefined}
            className={`resort-label flex items-center gap-1.5 rounded-full border border-white px-2.5 py-1.5 text-left text-[13px] ${
              selected || cardOpen
                ? "bg-primary text-primary-foreground"
                : closed
                  ? "bg-[#e4e8ee] text-[#3a475c]"
                  : "bg-card text-ink"
            }`}
          >
            {closed && (
              <span className="size-2 shrink-0 rounded-full bg-[#8390a3]" />
            )}
            <span className="font-semibold leading-tight">
              {shortResortName(r.name, locale)}
            </span>
            {/* one number, and only one the resort reported: a model's depth has its label
                on the resort's page, where there is room for it */}
            {projected && !selected && !cardOpen && (
              <span
                data-projected={projection}
                className={`leading-tight tabular-nums ${ahead ? "text-mute" : "font-bold"}`}
              >
                {projection === "snow" && !ahead ? (
                  <NewSnow snow={s} unit />
                ) : (
                  projected.value
                )}
              </span>
            )}
            {s && !projected && !selected && !cardOpen && (
              <span
                data-snow-badge={r.id}
                data-snow-depth-cm={s.reportedDepthCm ?? ""}
                data-stale={isStale(s.asOf, now) || undefined}
                className="font-bold leading-tight tabular-nums"
              >
                {fmtCm(s.reportedDepthCm)}
              </span>
            )}
          </button>
        </Marker>
      );
    });
}
