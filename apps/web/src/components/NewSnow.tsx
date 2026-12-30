import { cn } from "cn";
import { StaleClock } from "@/components/SourceLabel";
import { useI18n } from "@/lib/i18n";
import { headlineNewSnow, type ResortSnow } from "@/lib/snow-contract";
import { isStale, isToday, readSource, sourceTime } from "@/lib/snow-source";

/** A model's centimetres, whole: a decimal would claim a precision it doesn't have. */
export const estimatedCm = (cm: number) =>
  cm > 0 && cm < 1 ? "<1" : `${Math.round(cm)}`;

/**
 * New snow in a cell or on a label. A resort's own figure is bold; the model's is light, grey
 * and says "est." right beside it, so the two can't be taken for each other in one column.
 */
export function NewSnow({
  snow,
  unit = false,
  className,
}: {
  snow: ResortSnow | null | undefined;
  /** "cm" beside the number, or only read out where a column's head says it */
  unit?: boolean;
  /** the size of the number */
  className?: string;
}) {
  const { t } = useI18n();
  const fresh = headlineNewSnow(snow);
  if (!fresh) return <span className={cn("font-bold", className)}>—</span>;
  const cm = <span className={unit ? undefined : "sr-only"}> cm</span>;
  return fresh.reported ? (
    <span data-new-snow="reported" className={cn("font-bold", className)}>
      {Math.round(fresh.cm)}
      {cm}
    </span>
  ) : (
    <span data-new-snow="model" className="whitespace-nowrap text-mute">
      <span className={cn("font-normal", className)}>
        {estimatedCm(fresh.cm)}
        {cm}
      </span>{" "}
      <span className="text-[11px] font-normal">{t.estShort}</span>
    </span>
  );
}

/**
 * What the number is, in words: "New snow today" is the resort's, "24 h" the model's. Given the
 * time now, a report from another day is no longer called today's.
 */
export function useNewSnowName(): (
  snow: ResortSnow | null | undefined,
  now?: Date,
) => string {
  const { t } = useI18n();
  return (snow, now) => {
    if (!snow || !headlineNewSnow(snow)?.reported) return t.newSnow24h;
    return now && !isToday(snow.newSnowAsOf, now)
      ? t.newSnowOldDay
      : t.newSnowToday;
  };
}

/**
 * Whose report a row shows and when it was updated, under the resort's name: the time its page
 * and its map label give too. Older than 90 minutes gets a clock.
 */
export function ReportTime({
  snow,
  now,
  wrap = false,
}: {
  snow: ResortSnow | undefined;
  now: Date;
  /** the row may grow: the time takes a line of its own before the source is cut */
  wrap?: boolean;
}) {
  const { locale, t } = useI18n();
  if (!snow || snow.depthSource !== "reported") return null;
  return (
    // in a narrow column the source gives way, never the time
    <span
      className={cn(
        "flex min-w-0 gap-x-1 text-[11px] leading-4 tracking-tight text-mute",
        wrap && "flex-wrap",
      )}
    >
      <span className="sr-only">
        {readSource(snow.source)?.checkedOnly ? t.kindChecked : t.kindUpdated}
      </span>
      {isStale(snow.asOf, now) && (
        <span className="-mr-1 shrink-0">
          <StaleClock />
        </span>
      )}
      <span className="truncate" data-row-source>
        {readSource(snow.source)?.provider}
      </span>
      <time dateTime={snow.asOf} className="shrink-0">
        {sourceTime(snow.asOf, now, locale)}
      </time>
    </span>
  );
}
