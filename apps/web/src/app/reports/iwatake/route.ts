import { connection } from "next/server";
import { parseIwatake } from "@/lib/iwatake";
import { trailMaps } from "@/lib/trail-maps";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "public, max-age=0, s-maxage=900" };
  try {
    const response = await fetch(trailMaps.iwatake as string, {
      signal: AbortSignal.timeout(6000),
      redirect: "error",
      cache: "no-store",
    });
    if (response.ok)
      return Response.json(parseIwatake(await response.text()), { headers });
  } catch {
    // The map remains usable during an operator outage.
  }
  return Response.json(null, { headers });
}
