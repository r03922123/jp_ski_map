"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { HeroStat } from "@/components/HeroStat";
import { LiftStatusBar } from "@/components/LiftStatusBar";
import { estimatedCm, useNewSnowName } from "@/components/NewSnow";
import { ResortStatus } from "@/components/ResortCard";
import { ShareCard } from "@/components/ShareCard";
import { minus } from "@/components/SkiDayStrip";
import type { Resort, ResortSnow, ResortWeather } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  headlineDepth,
  headlineNewSnow,
  pointLabel,
} from "@/lib/snow-contract";
import { parchmentWords } from "./strings";

/**
 * A resort's report in ink. Its numbers, labels, sources and empty states are the home page's
 * own components, so the two can't say different things (tests/parchment.test.tsx compares).
 */
export function InkDetailCard({
  resort,
  snow,
  weather,
  waiting,
  onShare,
  onClose,
}: {
  resort: Resort;
  snow: ResortSnow | null;
  weather: ResortWeather | null;
  /** no answer yet, as against an answer without a value */
  waiting: boolean;
  /** Share reads a new report: this card has to show the same one */
  onShare: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const words = parchmentWords(locale);
  const newSnowName = useNewSnowName();
  const heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each resort's card is a new one to read
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [resort.id]);
  const depth = headlineDepth(snow);
  const fresh = headlineNewSnow(snow);
  const [name, other] =
    locale === "ja"
      ? [resort.name.ja, resort.name.en]
      : [resort.name.en, resort.name.ja];
  return (
    <section
      aria-label={`${words.resortSnow}: ${name}`}
      data-ink-card={resort.id}
      className="pm-card"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="pm-card-title">
            {name}
          </h2>
          <p className="m-0 text-sm">{other}</p>
        </div>
        {snow && (
          // capture: the press is the share button's own
          <span onClickCapture={onShare}>
            <ShareCard area={resort.id} className="pm-round" />
          </span>
        )}
        <button
          type="button"
          aria-label={t.closeWord}
          className="pm-round"
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      {waiting ? (
        <output className="block py-4">{t.loadingWord}</output>
      ) : (
        <>
          <ResortStatus
            isOpen={weather?.isOpen ?? null}
            lifts={snow?.lifts ?? null}
            className="mt-2 py-1 text-[13px]"
          />
          <div className="my-3 grid grid-cols-2 items-end gap-x-4 gap-y-2.5">
            <HeroStat
              data-snow-depth=""
              label={
                depth && !depth.reported
                  ? t.depthAtSummit
                  : snow?.reportedDepthAt
                    ? `${t.sortDepth} · ${pointLabel(snow.reportedDepthAt, locale)}`
                    : t.sortDepth
              }
              value={depth && `${Math.round(depth.cm)}`}
              unit="cm"
              source={snow?.source}
              at={snow?.asOf}
            />
            <HeroStat
              data-snow-new={
                fresh ? (fresh.reported ? "reported" : "model") : "none"
              }
              size="second"
              label={fresh ? newSnowName(snow) : t.newSnowWord}
              value={
                fresh &&
                (fresh.reported
                  ? `${Math.round(fresh.cm)}`
                  : estimatedCm(fresh.cm))
              }
              unit=" cm"
              source={snow?.newSnowSource}
              at={snow?.newSnowAsOf}
              estimate={fresh?.reported === false}
            />
            <HeroStat
              data-snow-temp=""
              size="line"
              label={t.summitWord}
              value={
                snow?.temperatureC == null ? null : minus(snow.temperatureC)
              }
              unit="°"
              source={snow?.temperatureSource}
              at={snow?.temperatureAsOf}
            />
          </div>
          <LiftStatusBar lifts={snow?.lifts} />
        </>
      )}
      {/* a whole page load: the two pages share no state */}
      <a href={`/?area=${resort.id}`} className="pm-link">
        {words.seeOnMain}
      </a>
    </section>
  );
}
