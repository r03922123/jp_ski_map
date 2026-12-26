import type { Metadata } from "next";
import { TODAY, VALLEY } from "@/lib/share/facts";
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

type Link = {
  /** the card: a resort, the valley or today's pick */
  card: string;
  path: string;
  title: string;
  description: string;
  alt: string;
};

/**
 * The tags LINE, Instagram, Threads and X read (SPEC-share-cards). The numbers are only in
 * the picture, with their source and time: apps keep a preview for days.
 */
function preview(link: Link, now: Date): Metadata {
  const { title, description } = link;
  // the slot makes the address new when the report may be, or apps would keep the old picture
  const picture = {
    url: `/card/${link.card}?format=og&at=${slotOf(now)}`,
    ...FORMATS.og,
    type: "image/png",
    alt: link.alt,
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
      url: link.path,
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

const SAYS = "reported new snow, depth and lifts, with source and time";

/** A link to a resort's view, or to the app. */
export function linkPreview(area: string | null, now: Date): Metadata {
  if (area === null || !Object.hasOwn(RESORT_NAMES, area))
    return preview(
      {
        card: VALLEY,
        path: "/",
        title: "Hakuba Ski Map",
        description:
          "Snow reports, buses and walks for the ten ski resorts of Hakuba Valley, on a 3D map",
        alt: `Hakuba Valley: ${SAYS}`,
      },
      now,
    );
  const name = RESORT_NAMES[area];
  return preview(
    {
      card: area,
      path: `/?area=${area}`,
      title: `${name} snow report · Hakuba Ski Map`,
      description:
        "New snow, depth and open lifts as the resort reported them, on a 3D map of Hakuba Valley",
      alt: `${name}: ${SAYS}`,
    },
    now,
  );
}

/** The morning brief. */
export const briefPreview = (now: Date): Metadata =>
  preview(
    {
      card: TODAY,
      path: "/today",
      title: "Hakuba this morning · Powder Pick",
      description:
        "All ten resorts of Hakuba Valley by the new snow they reported today, with source and time",
      alt: `Today's Powder Pick, or that there is none: ${SAYS}`,
    },
    now,
  );
