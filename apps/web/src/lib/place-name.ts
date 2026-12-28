import type { Locale, Messages } from "@/lib/i18n";
import type { PlaceInput } from "@/lib/saved-places";

type Named = Pick<PlaceInput, "name" | "nameJa">;

/**
 * A place's name in the page's language, for showing it. `name` itself stays as it is: buses
 * and links are matched by it.
 */
export function shownName(place: Named, locale: Locale, t: Messages): string {
  if (place.name === "Dropped pin") return t.droppedPin;
  if (place.name === "Chosen place") return t.chosenPlace;
  return (locale === "ja" && place.nameJa) || place.name;
}

/** The From box's text: the start's name, and that it is My hotel when the trip says so. */
export function startName(
  searchLabel: string | null,
  from: Named | null,
  locale: Locale,
  t: Messages,
): string | null {
  if (!from) return searchLabel;
  const name = shownName(from, locale, t);
  if (searchLabel === null || searchLabel === from.name) return name;
  if (searchLabel === `My hotel · ${from.name}`)
    return `${t.chipMyHotel} · ${name}`;
  return shownName({ name: searchLabel }, locale, t);
}
