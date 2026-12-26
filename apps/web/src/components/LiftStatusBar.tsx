"use client";

import { SourceLabel } from "@/components/SourceLabel";
import type { LiftStatus } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * Lifts running out of all of them: one segment a lift, grey when none runs, yellow when
 * some do, green when all do. The total is the lifts the resort's daily status follows, which
 * can be fewer than stand on the mountain. Without today's report there is no count and no bar:
 * the mountain's total is another number and never stands in for it.
 */
export function LiftStatusBar({
  lifts,
}: {
  lifts: LiftStatus | null | undefined;
}) {
  const { t } = useI18n();
  const total = lifts?.total ?? 0;
  const open = lifts?.open ?? 0;
  const state = !lifts
    ? "unknown"
    : open === 0
      ? "none"
      : open < total
        ? "some"
        : "all";
  return (
    <section data-lift-status={state}>
      <h3 className="m-0 flex items-baseline justify-between text-[17px] leading-tight font-bold text-ink">
        {t.liftsRunning}
        <span
          className="tabular-nums"
          role="img"
          aria-label={lifts ? t.liftsOpenOf(open, total) : t.noReportToday}
        >
          {lifts ? `${open} / ${total}` : "—"}
        </span>
      </h3>
      {lifts && (
        <div aria-hidden="true" className="my-1.5 flex h-3.5 gap-0.5">
          {Array.from({ length: total }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: identical segments in a fixed row
              key={i}
              className={`flex-1 rounded-[2px] ${
                i >= open
                  ? "bg-[#d3dbe5]"
                  : state === "all"
                    ? "bg-run-easy"
                    : "bg-partly"
              }`}
            />
          ))}
        </div>
      )}
      {lifts ? (
        <>
          <p className="m-0 text-[11px] text-mute">
            {t.liftsReportedOf(total)}
          </p>
          <SourceLabel source={lifts.source} at={lifts.asOf} />
        </>
      ) : (
        <p className="m-0 text-[11px] text-mute">{t.noReportToday}</p>
      )}
    </section>
  );
}
