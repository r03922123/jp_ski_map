import { useI18n } from "@/lib/i18n";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" });

/** The first walk only. Drop the seconds so rounding never sends someone out late. */
export function LeaveBy({
  departure,
  walkS,
  estimated,
}: {
  departure: string;
  walkS: number | null;
  estimated: boolean;
}) {
  const { t, locale } = useI18n();
  if (walkS == null) return null;
  const bus = new Date(departure);
  const leave = new Date(
    Math.floor((bus.getTime() - walkS * 1000) / 60_000) * 60_000,
  );
  const previousDay = day.format(leave) !== day.format(bus);
  return (
    <p
      data-leave-by
      className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ink"
    >
      <span className="text-sm font-semibold">{t.leaveBy}</span>
      {previousDay &&
        leave.toLocaleDateString(locale === "ja" ? "ja-JP" : "en-US", {
          timeZone: "Asia/Tokyo",
          month: "short",
          day: "numeric",
        })}
      <time
        dateTime={leave.toISOString()}
        className="text-[36px] leading-tight font-extrabold tabular-nums"
      >
        {estimated && "≈"}
        {clock.format(leave)}
      </time>
      <span className="text-xs text-mute">JST</span>
    </p>
  );
}
