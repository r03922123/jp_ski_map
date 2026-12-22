"use client";

import { SourceLabel } from "@/components/SourceLabel";
import { cn } from "@/lib/utils";

/** One number with its label above and its source right below: the three never come apart. */
export function HeroStat({
  label,
  value,
  unit,
  source,
  at,
  size = "hero",
  onSky = false,
  ...data
}: {
  label: string;
  /** already formatted; null renders "—", never 0 */
  value: string | null;
  unit: string;
  source: string | null | undefined;
  at: string | null | undefined;
  size?: "hero" | "second";
  onSky?: boolean;
  [key: `data-${string}`]: string;
}) {
  return (
    <div {...data}>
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
          "m-0 mt-1 tabular-nums",
          size === "hero"
            ? "text-[48px]/none font-extrabold tracking-[-0.02em]"
            : "text-[28px]/none font-bold",
          onSky ? "text-white" : "text-ink",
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
      </p>
      {value !== null && (
        <SourceLabel source={source} at={at} onSky={onSky} className="mt-1.5" />
      )}
    </div>
  );
}
