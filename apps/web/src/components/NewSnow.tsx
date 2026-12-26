import { useI18n } from "@/lib/i18n";
import { headlineNewSnow, type ResortSnow } from "@/lib/snow-contract";
import { sourceTime } from "@/lib/snow-source";
import { cn } from "@/lib/utils";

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

/** What the number is, in words: "New snow today" is the resort's, "24 h" the model's. */
export function useNewSnowName(): (
  snow: ResortSnow | null | undefined,
) => string {
  const { t } = useI18n();
  return (snow) =>
    headlineNewSnow(snow)?.reported ? t.newSnowToday : t.newSnow24h;
}

/** When a resort last reported, under its name: the time its page and its map label give too. */
export function ReportTime({
  snow,
  now,
}: {
  snow: ResortSnow | undefined;
  now: Date;
}) {
  const { locale, t } = useI18n();
  if (!snow || snow.depthSource !== "reported") return null;
  return (
    // in a narrow column the word gives way, never the time
    <span className="flex min-w-0 gap-1 text-[11px] leading-4 tracking-tight text-mute">
      <span className="truncate">{t.kindReported}</span>
      <time dateTime={snow.asOf} className="shrink-0">
        {sourceTime(snow.asOf, now, locale)}
      </time>
    </span>
  );
}
