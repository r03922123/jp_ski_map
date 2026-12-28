import type { NextRequest } from "next/server";
import {
  briefFacts,
  type CardFacts,
  cardFacts,
  TODAY,
} from "@/lib/share/facts";
import { isFormat } from "@/lib/share/layout";
import { fetchBriefData, fetchCardData, renderCard } from "@/lib/share/render";
import { secondsLeftInSlot } from "@/lib/share/slot";
import { STALE_MS } from "@/lib/snow-source";

const refuse = (status: number, why: string) =>
  new Response(why, { status, headers: { "Cache-Control": "no-store" } });

/** The brief's card marks a report as it passes 90 minutes: no copy may outlive that moment. */
const secondsFresh = (facts: CardFacts, now: Date) =>
  Math.min(
    secondsLeftInSlot(now),
    ...[facts.newSnow, facts.depth, facts.lifts].flatMap(({ at, stale }) =>
      at && stale === false
        ? [Math.ceil((Date.parse(at) + STALE_MS - now.getTime()) / 1000) + 1]
        : [],
    ),
  );

/** /card/<resort id | valley | today>?format=feed|story|og: the share card as a PNG (SPEC-share-cards). */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/card/[area]">,
) {
  const { area } = await params;
  const format = request.nextUrl.searchParams.get("format") ?? "feed";
  if (!isFormat(format)) return refuse(400, "unknown format");
  const now = new Date();
  let facts: CardFacts | null;
  try {
    facts =
      area === TODAY
        ? briefFacts(...(await fetchBriefData()), now)
        : cardFacts(area, ...(await fetchCardData()), now);
  } catch (e) {
    console.error("share card: no snow report", e);
    return refuse(502, "the snow report could not be read");
  }
  if (!facts) return refuse(404, "unknown resort");
  return new Response(await renderCard(facts, format), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": `inline; filename="hakuba-${area}-${format}.png"`,
      "Cache-Control": `public, max-age=0, s-maxage=${secondsFresh(facts, now)}`,
    },
  });
}
