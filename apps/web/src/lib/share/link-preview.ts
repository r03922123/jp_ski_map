import type { Metadata } from "next";
import { VALLEY } from "@/lib/share/facts";
import { APP_URL, FORMATS } from "@/lib/share/layout";
import { slotOf } from "@/lib/share/slot";

/** The resorts' short names, as in data/resorts.json (a test compares them). */
export const RESORT_NAMES: Record<string, string> = {
  jigatake: "Jigatake",
  kashimayari: "Kashimayari",
  sanosaka: "SANOSAKA",
  goryu: "GORYU",
  hakuba47: "Hakuba47",
  "happo-one": "Happo-One",
  iwatake: "Iwatake",
  tsugaike: "Tsugaike",
  norikura: "Norikura",
  cortina: "Cortina",
};

/**
 * What a link to a resort's view, or to the app, unfurls to (SPEC-share-cards). The numbers
 * are only in the picture, with their source and time: apps keep a preview for days.
 */
export function linkPreview(area: string | null, now: Date): Metadata {
  const known = area !== null && Object.hasOwn(RESORT_NAMES, area);
  const id = known ? area : VALLEY;
  const title = known
    ? `${RESORT_NAMES[area]} snow report · Hakuba Ski Map`
    : "Hakuba Ski Map";
  const description = known
    ? "New snow, depth and open lifts as the resort reported them, on a 3D map of Hakuba Valley"
    : "Snow reports, buses and walks for the ten ski resorts of Hakuba Valley, on a 3D map";
  // the slot makes the address new when the report may be, or apps would keep the old picture
  const picture = {
    url: `/card/${id}?format=og&at=${slotOf(now)}`,
    ...FORMATS.og,
    type: "image/png",
    alt: `${known ? RESORT_NAMES[area] : "Hakuba Valley"}: reported new snow, depth and lifts, with source and time`,
  };
  return {
    metadataBase: new URL(`https://${APP_URL}`),
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      siteName: "Hakuba Ski Map",
      url: known ? `/?area=${id}` : "/",
      images: [picture],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [picture],
    },
  };
}
