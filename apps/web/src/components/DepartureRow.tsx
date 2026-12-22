"use client";

import { useI18n } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";
import { cn } from "@/lib/utils";

/**
 * One departure, 56 px: how long until it leaves in bold on the left, its clock time small on
 * the right. A bus that has left fades. Offline there is no live countdown to trust, so the
 * row gives the saved clock time and says it is saved.
 */
export function DepartureRow({
  minutes,
  clock,
  line,
  lineColor,
  to,
  onClick,
}: {
  /** whole minutes from now; below 0 it has left */
  minutes: number;
  clock: string;
  line: string;
  lineColor: string;
  to: string;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const offline = useOffline();
  const left = minutes < 0;
  return (
    <button
      type="button"
      onClick={onClick}
      data-departed={left || undefined}
      className={cn(
        "flex h-14 w-full items-center gap-3 rounded-lg px-1 text-left hover:bg-muted",
        left && "opacity-40",
      )}
    >
      {offline ? (
        <span className="w-[5.5rem] shrink-0 text-lg font-bold text-ink tabular-nums">
          {clock}
        </span>
      ) : left ? (
        <span className="w-[5.5rem] shrink-0 text-lg font-bold text-ink">
          {t.departedWord}
        </span>
      ) : (
        <span
          data-departure-mins
          className="w-[5.5rem] shrink-0 text-lg font-bold whitespace-nowrap text-ink tabular-nums"
        >
          {t.inMinutes(minutes)}
        </span>
      )}
      <span
        className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold text-white"
        style={{ backgroundColor: lineColor }}
      >
        {line}
      </span>
      <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{to}</span>
      <span className="shrink-0 text-[13px] text-mute tabular-nums">
        {offline ? t.cachedWord : clock}
      </span>
    </button>
  );
}
