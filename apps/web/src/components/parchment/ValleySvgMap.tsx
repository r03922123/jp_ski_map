"use client";

import type { ReactNode } from "react";
import { Waiting } from "@/components/Waiting";
import type { Resort, ResortSnow, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { shortResortName } from "@/lib/resort-name";
import { fmtCm } from "@/lib/snow-contract";
import { isStale, readSource, sourceTime } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { labelOffset } from "./label-offsets";
import { Ornaments } from "./Ornaments";
import { type Point, pointOf, SHEET } from "./project";
import { parchmentWords } from "./strings";

const percent = ({ x, y }: Point) => ({
  left: `${(x / SHEET.width) * 100}%`,
  top: `${(y / SHEET.height) * 100}%`,
});

/**
 * The sheet: ornaments, then the shuttle lines, then the resorts. A resort's label is a real
 * button over the drawing, so its text keeps a readable size on a phone. It says what the
 * home page's label says: the name and the depth the resort reported.
 */
export function ValleySvgMap({
  resorts,
  toSheet,
  snowByResort,
  snowWaiting,
  weatherByResort,
  selectedId,
  onSelect,
  children,
}: {
  resorts: Resort[];
  toSheet: (coord: { lat: number; lng: number }) => Point;
  snowByResort: Map<string, ResortSnow>;
  snowWaiting: boolean;
  weatherByResort: Map<string, ResortWeather>;
  selectedId: string | null;
  onSelect: (resortId: string) => void;
  /** the shuttle lines */
  children?: ReactNode;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const now = useNow(60_000);
  const placed = resorts.flatMap((resort) => {
    const coord = pointOf(resort);
    return coord ? [{ resort, at: toSheet(coord) }] : [];
  });
  return (
    <figure className="m-0">
      <section aria-label={words.mapLabel} className="pm-sheet">
        <Ornaments />
        {children}
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${SHEET.width} ${SHEET.height}`}
          className="pointer-events-none absolute inset-0 size-full"
        >
          {placed.map(({ resort, at }) => {
            const [dx, dy] = labelOffset(resort.id);
            const on = resort.id === selectedId;
            return (
              <g key={resort.id} stroke="#3b2a18" strokeWidth={1.4}>
                <path d={`M${at.x} ${at.y}l${dx} ${dy}`} />
                <circle
                  cx={at.x}
                  cy={at.y}
                  r={on ? 9 : 7}
                  fill={on ? "#8c3b2a" : "#f2e3c0"}
                  strokeWidth={2.2}
                />
                <path
                  d={`M${at.x - 3.6} ${at.y + 2.4}l3.6 -5.4l3.6 5.4z`}
                  fill={on ? "#f2e3c0" : "#3b2a18"}
                  stroke="none"
                />
              </g>
            );
          })}
        </svg>
        {placed.map(({ resort: r, at }) => {
          const [dx, dy] = labelOffset(r.id);
          const s = snowByResort.get(r.id);
          const closed = weatherByResort.get(r.id)?.isOpen === false;
          const from = readSource(s?.source);
          const provenance =
            from && s
              ? `${{ reported: t.kindReported, model: t.kindModel, forecast: t.kindForecast }[from.kind]} · ${from.provider} · ${sourceTime(s.asOf, now, locale)}`
              : undefined;
          return (
            <button
              key={r.id}
              type="button"
              data-parchment-resort={r.id}
              // a map label: it keeps its size, and pm-label::after gives the finger its room
              data-touch-exempt=""
              data-side={dx < 0 ? "left" : "right"}
              data-closed={closed || undefined}
              aria-pressed={r.id === selectedId}
              title={provenance}
              aria-label={[
                locale === "ja" ? r.name.ja : r.name.en,
                closed && t.closedNow,
                s && `${t.snowReportedDepth} ${fmtCm(s.reportedDepthCm)}`,
                provenance,
              ]
                .filter(Boolean)
                .join(", ")}
              className="pm-label"
              style={percent({ x: at.x + dx, y: at.y + dy })}
              onClick={() => onSelect(r.id)}
            >
              <span>{shortResortName(r.name, locale)}</span>
              {s ? (
                <span
                  data-parchment-depth={s.reportedDepthCm ?? ""}
                  data-stale={isStale(s.asOf, now) || undefined}
                  className="pm-depth"
                >
                  {fmtCm(s.reportedDepthCm)}
                </span>
              ) : (
                snowWaiting && <Waiting className="w-5" />
              )}
            </button>
          );
        })}
      </section>
      <figcaption className="mt-1.5 text-center text-sm italic">
        {words.notToScale}
      </figcaption>
    </figure>
  );
}
