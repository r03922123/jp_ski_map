"use client";

import { SourceLabel } from "@/components/SourceLabel";
import { useI18n } from "@/lib/i18n";
import { isStale } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

/** One number with its label above and its source right below: the three never come apart. */
export function HeroStat({
  label,
  value,
  unit,
  source,
  at,
  size = "hero",
  estimate = false,
  onSky = false,
  ...data
}: {
  label: string;
  /** already formatted; null renders "—", never 0 */
  value: string | null;
  unit: string;
  source: string | null | undefined;
  at: string | null | undefined;
  /** "line": label, number and source beside each other, across the card */
  size?: "hero" | "second" | "line";
  onSky?: boolean;
  /** a model's number: light, dimmed and marked beside it, never like a measured one */
  estimate?: boolean;
  [key: `data-${string}`]: string;
}) {
  const { t } = useI18n();
  const now = useNow(60_000);
  const stale = value !== null && isStale(at, now);
  return (
    <div
      {...data}
      className={
        size === "line"
          ? "col-span-full flex flex-wrap items-baseline gap-x-2"
          : undefined
      }
    >
      <p
        className={cn(
          "m-0 text-[11px] font-semibold uppercase tracking-[0.07em]",
          onSky ? "text-on-sky" : "text-mute",
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "m-0 tabular-nums",
          size !== "line" && "mt-1",
          size === "hero"
            ? "text-[48px]/none font-extrabold tracking-[-0.02em]"
            : size === "second"
              ? "text-[28px]/none font-bold"
              : "text-xl/none font-bold",
          // old: greyed as well as marked with the clock. Still 3:1, as large text needs
          stale || estimate
            ? onSky
              ? "text-[#b7c6d8]"
              : "text-mute"
            : onSky
              ? "text-white"
              : "text-ink",
          estimate && "font-normal",
        )}
      >
        {value ?? "—"}
        {value !== null && (
          <span
            className={cn(
              "tracking-normal",
              size === "hero" ? "ml-1 text-xl font-bold" : "",
            )}
          >
            {unit}
          </span>
        )}
        {value !== null && estimate && (
          <span className="ml-1 text-xs font-normal tracking-normal">
            {t.estShort}
          </span>
        )}
      </p>
      {value !== null && (
        <SourceLabel
          source={source}
          at={at}
          onSky={onSky}
          className={size === "line" ? undefined : "mt-1.5"}
        />
      )}
    </div>
  );
}
