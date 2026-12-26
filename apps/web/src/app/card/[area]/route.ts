import type { NextRequest } from "next/server";
import { cardFacts } from "@/lib/share/facts";
import { isFormat } from "@/lib/share/layout";
import { fetchCardData, renderCard } from "@/lib/share/render";
import { secondsLeftInSlot } from "@/lib/share/slot";

const refuse = (status: number, why: string) =>
  new Response(why, { status, headers: { "Cache-Control": "no-store" } });

/** /card/<resort id | valley>?format=feed|story|og: the share card as a PNG (SPEC-share-cards). */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/card/[area]">,
) {
  const { area } = await params;
  const format = request.nextUrl.searchParams.get("format") ?? "feed";
  if (!isFormat(format)) return refuse(400, "unknown format");
  const now = new Date();
  let data: Awaited<ReturnType<typeof fetchCardData>>;
  try {
    data = await fetchCardData();
  } catch (e) {
    console.error("share card: no snow report", e);
    return refuse(502, "the snow report could not be read");
  }
  const facts = cardFacts(area, ...data, now);
  if (!facts) return refuse(404, "unknown resort");
  return new Response(await renderCard(facts, format), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": `inline; filename="hakuba-${area}-${format}.png"`,
      "Cache-Control": `public, max-age=0, s-maxage=${secondsLeftInSlot(now)}`,
    },
  });
}
