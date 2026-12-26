import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { MapShell } from "@/components/MapShell";
import { linkPreview } from "@/lib/share/link-preview";

/** The preview of the view the link opens (SPEC-share-cards). */
export async function generateMetadata({
  searchParams,
}: PageProps<"/">): Promise<Metadata> {
  const { area } = await searchParams;
  return linkPreview(typeof area === "string" ? area : null, new Date());
}

/** Tells Next that only the metadata waits for the request: the page itself stays prerendered. */
async function AtRequest() {
  await connection();
  return null;
}

export default function Home() {
  return (
    <>
      <MapShell />
      <Suspense>
        <AtRequest />
      </Suspense>
    </>
  );
}
