import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ParchmentMap } from "@/components/parchment/ParchmentMap";
import { linkPreview } from "@/lib/share/link-preview";

const one = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : null;

const TITLE = "Parchment map · Hakuba Ski Map";
const DESCRIPTION =
  "Hakuba Valley drawn in ink: ten ski resorts with the snow they reported, and the shuttle lines between them";

/** The home page's preview picture (the live snow card), under this page's own name. */
export async function generateMetadata({
  searchParams,
}: PageProps<"/parchment">): Promise<Metadata> {
  const { resort } = await searchParams;
  await connection(); // the picture's address has the time in it
  const base = linkPreview(one(resort), new Date());
  const words = { title: TITLE, description: DESCRIPTION };
  return {
    ...base,
    ...words,
    openGraph: { ...base.openGraph, ...words, url: "/parchment" },
    twitter: { ...base.twitter, ...words },
  };
}

async function Parchment({
  searchParams,
}: Pick<PageProps<"/parchment">, "searchParams">) {
  const { open, resort, from, to } = await searchParams;
  return (
    <ParchmentMap
      initialOpen={one(open) === "1"}
      initialResort={one(resort)}
      initialFrom={one(from)}
      initialTo={one(to)}
    />
  );
}

/** /parchment: the valley as an illustrated ink map (SPEC-parchment-map). */
export default function ParchmentPage({
  searchParams,
}: PageProps<"/parchment">) {
  return (
    <Suspense
      fallback={<main className="h-dvh" style={{ background: "#eddcb4" }} />}
    >
      <Parchment searchParams={searchParams} />
    </Suspense>
  );
}
