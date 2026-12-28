import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { Brief, Resort, ResortSnow, WeatherSnapshot } from "@/lib/api";
import type { CardFacts } from "@/lib/share/facts";
import { FORMATS, type Format, shareCard } from "@/lib/share/layout";
import { withText, wordsOf } from "@/lib/share/png-text";

// next.config.ts puts this folder in the function: the names are only known at run time
const asset = (name: string) =>
  readFile(path.join(process.cwd(), "src/assets/card", name));

const WEIGHTS = [400, 600, 700] as const;
const fonts = Promise.all(
  WEIGHTS.map(async (weight) => ({
    name: "Inter",
    data: await asset(`Inter-${weight}.ttf`),
    weight,
    style: "normal" as const,
  })),
);
// asked for at import: a failure is for the first card to report, not for the process
fonts.catch(() => {});

/** The card as a PNG that also carries its words. */
export async function renderCard(facts: CardFacts, format: Format) {
  const terrain = (await asset(`${facts.area}.jpg`)).toString("base64");
  const card = shareCard(facts, format, `data:image/jpeg;base64,${terrain}`);
  const png = await new ImageResponse(card, {
    ...FORMATS[format],
    fonts: await fonts,
  }).arrayBuffer();
  return withText(new Uint8Array(png), wordsOf(card).join("\n"));
}

/**
 * Where the server reads the API: the address the browser's /api goes to. On Vercel that is
 * the public site, whose CDN holds one snow answer per half hour, so a card and the page it
 * was shared from read the same one.
 */
const API_ORIGIN =
  process.env.API_URL ??
  (process.env.VERCEL
    ? "https://jp-ski-map.vercel.app"
    : "http://127.0.0.1:8010");

async function getApi<T>(apiPath: string): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${apiPath}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${apiPath} answered ${res.status}`);
  return res.json();
}

export const fetchCardData = () =>
  Promise.all([
    getApi<Resort[]>("/api/resorts"),
    getApi<ResortSnow[]>("/api/snow/resorts"),
  ]);

export const fetchBriefData = () =>
  Promise.all([
    getApi<Brief>("/api/brief"),
    getApi<Resort[]>("/api/resorts"),
    // who is closed: without it a closed resort could be the pick
    getApi<WeatherSnapshot>("/api/weather"),
  ]);
