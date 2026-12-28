import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { MorningBrief, ReadingReports } from "@/components/MorningBrief";
import { briefPreview } from "@/lib/share/link-preview";
import { fetchBriefData } from "@/lib/share/render";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return briefPreview(new Date());
}

async function Today() {
  await connection();
  const data = await fetchBriefData().catch((e) => {
    console.error("brief: no snow report", e);
    return null;
  });
  return (
    <MorningBrief
      brief={data?.[0] ?? null}
      resorts={data?.[1] ?? []}
      weather={data?.[2]}
    />
  );
}

/** /today: the morning's reported snow and its Powder Pick, for a post to link to. */
export default function TodayPage() {
  return (
    <main className="h-dvh overflow-y-auto bg-[#07090d] text-[#eafcff]">
      <Suspense fallback={<ReadingReports />}>
        <Today />
      </Suspense>
    </main>
  );
}
