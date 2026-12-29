import type { BusOption } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** The timetable's fare for this ride. Some online payments cover another ride. */
export function BusFare({
  ride,
}: {
  ride: Pick<BusOption, "adultJpy" | "freeWithPass">;
}) {
  const { t } = useI18n();
  // A saved response from before fares were included has no price.
  if (ride.adultJpy == null) return null;
  return (
    <span
      data-bus-fare
      className="block text-xs leading-snug text-ink tabular-nums"
    >
      {ride.adultJpy === 0
        ? t.rideFree
        : t.rideFare(ride.adultJpy.toLocaleString("en-US"))}
      {ride.adultJpy > 0 && ride.freeWithPass && t.eligiblePass}
    </span>
  );
}
