"use client";

import Link from "next/link";
import cortina from "@/assets/card/cortina.jpg";
import goryu from "@/assets/card/goryu.jpg";
import hakuba47 from "@/assets/card/hakuba47.jpg";
import happoOne from "@/assets/card/happo-one.jpg";
import iwatake from "@/assets/card/iwatake.jpg";
import jigatake from "@/assets/card/jigatake.jpg";
import kashimayari from "@/assets/card/kashimayari.jpg";
import norikura from "@/assets/card/norikura.jpg";
import sanosaka from "@/assets/card/sanosaka.jpg";
import tsugaike from "@/assets/card/tsugaike.jpg";
import valley from "@/assets/card/valley.jpg";
import { ShareCard } from "@/components/ShareCard";
import { StaleClock } from "@/components/SourceLabel";
import type { Brief, Resort, WeatherSnapshot } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { currentLifts, useLiftClock } from "@/lib/lift-lines";
import { shortResortName } from "@/lib/resort-name";
import {
  type CardFacts,
  cardFacts,
  closedResorts,
  type Fact,
  NOT_REPORTED,
  openPick,
  TODAY,
  VALLEY,
} from "@/lib/share/facts";
import { isStale, isToday } from "@/lib/snow-source";
import { useNow } from "@/lib/use-now";

/** The table's mountains, as on the share cards. */
const MOUNTAINS: Record<string, { src: string }> = {
  cortina,
  goryu,
  hakuba47,
  "happo-one": happoOne,
  iwatake,
  jigatake,
  kashimayari,
  norikura,
  sanosaka,
  tsugaike,
  valley,
};

const NUMBERS = ["newSnow", "depth", "lifts"] as const;

/** A number's name; on a later day than the brief's, its new snow is not today's. */
function useNumberName(old: boolean) {
  const { t } = useI18n();
  return (n: (typeof NUMBERS)[number]) =>
    n === "newSnow" && old ? t.newSnowOldDay : t.briefNumbers[n];
}

/** Under the numbers: one line where all three came together, else one for each. */
function Sources({
  facts,
  now,
  old,
}: {
  facts: CardFacts;
  now: Date;
  old: boolean;
}) {
  const { t } = useI18n();
  const say = (f: Fact) =>
    f.source === NOT_REPORTED ? (
      t.notReported
    ) : (
      <span data-stale={isStale(f.at, now) || undefined}>
        {isStale(f.at, now) && <StaleClock />}
        {t.kindUpdated} · {f.source}
      </span>
    );
  const nameOf = useNumberName(old);
  const same = NUMBERS.every((n) => facts[n].source === facts.newSnow.source);
  return (
    <p className="m-0 text-[11px] leading-snug text-[#a9bdd0]" data-sources>
      {same
        ? say(facts.newSnow)
        : NUMBERS.map((n) => (
            <span key={n} className="block">
              {nameOf(n)}: {say(facts[n])}
            </span>
          ))}
    </p>
  );
}

function Numbers({
  facts,
  now,
  old,
  hero,
}: {
  facts: CardFacts;
  now: Date;
  /** read on a later day than the brief's */
  old: boolean;
  hero?: boolean;
}) {
  const nameOf = useNumberName(old);
  return (
    <dl className="m-0 grid grid-cols-3 gap-2 tabular-nums">
      {NUMBERS.map((n) => (
        <div key={n}>
          <dt className="text-[11px] text-[#a9bdd0]">{nameOf(n)}</dt>
          <dd
            data-brief={n}
            data-stale={isStale(facts[n].at, now) || undefined}
            className={`m-0 font-bold ${hero ? "text-3xl" : "text-[17px]"} ${n === "newSnow" ? "text-[#7fefff]" : ""} data-stale:text-[#a9bdd0]`}
          >
            {facts[n].value}
            {facts[n].unit && (
              <span className="ml-1 text-xs font-semibold text-[#a9bdd0]">
                {facts[n].unit}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ReadingReports() {
  const { t } = useI18n();
  return (
    <output className="grid h-full place-items-center">
      {t.readingReports}
    </output>
  );
}

/** The day's reports, ranked by the API, with its Powder Pick on top (SPEC-share-cards). */
export function MorningBrief({
  brief,
  resorts,
  weather,
}: {
  brief: Brief | null;
  resorts: Resort[];
  weather: WeatherSnapshot | undefined;
}) {
  const { t, locale } = useI18n();
  const clock = useLiftClock(brief?.resorts);
  const now = useNow(60_000);
  const map = (
    <Link
      href="/"
      className="flex min-h-12 items-center justify-center rounded-[14px] border border-[#7fefff66] px-4 font-bold"
    >
      {t.openTheMap}
    </Link>
  );
  if (!brief)
    return (
      <div className="mx-auto flex h-full max-w-md flex-col justify-center gap-4 p-5">
        <p role="alert" className="m-0">
          {t.briefFailed}
        </p>
        <button
          type="button"
          className="min-h-12 rounded-[14px] bg-[#7fefff] font-bold text-[#07090d]"
          onClick={() => window.location.reload()}
        >
          {t.tryAgain}
        </button>
        {map}
      </div>
    );
  const noon = new Date(`${brief.day}T12:00:00+09:00`);
  const rows = brief.resorts.map((s) => ({
    ...s,
    lifts: currentLifts(s.lifts, clock),
  }));
  const factsOf = (area: string) =>
    cardFacts(area, resorts, rows, noon, undefined, locale);
  const nameOf = (id: string) => {
    const resort = resorts.find((r) => r.id === id);
    return resort ? shortResortName(resort.name, locale) : id;
  };
  const closed = closedResorts(weather);
  const { pick, noPick } = openPick(brief, closed);
  const picked = pick ? factsOf(pick) : null;
  // a place among the others only for a resort that is open and has a report
  const places = brief.resorts
    .filter((s) => s.newSnowCm !== null && !closed.has(s.resortId))
    .map((s) => s.resortId);
  // a page kept offline, or a tab left open, is read on a later day
  const old = !isToday(noon.toISOString(), now);
  const day = new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "Asia/Tokyo",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(noon);
  return (
    <article className="mx-auto max-w-xl px-4 pt-[calc(1.25rem+var(--safe-top,0px))] pb-[calc(1.5rem+var(--safe-bottom,0px))]">
      <h1 className="m-0 text-2xl font-extrabold">
        {old ? t.briefOld.title : t.briefTitle}
      </h1>
      <p className="mt-1 mb-4 text-[#7fefff]">
        {/* the server and the browser may differ by a comma in the date */}
        <time dateTime={brief.day} suppressHydrationWarning>
          {day}
        </time>
      </p>

      <section
        data-powder-pick={pick ?? ""}
        className="relative overflow-hidden rounded-2xl border border-[#7fefff66] shadow-[0_0_24px_#29e6ff40]"
      >
        {/* biome-ignore lint/performance/noImgElement: a finished picture; the optimizer is metered */}
        <img
          alt=""
          src={MOUNTAINS[pick ?? VALLEY]?.src}
          className="block h-72 w-full object-cover object-[50%_35%]"
        />
        {/* ends 12px before Share: the Japanese "no pick" is as wide as a phone */}
        <div className="absolute top-3 right-17 left-3">
          {picked && (
            <p className="m-0 mb-2 w-fit rounded bg-[#050c16d9] px-2.5 py-1 font-bold text-[#7fefff]">
              {old ? t.briefOld.powderPick : t.powderPick}
            </p>
          )}
          <h2 className="m-0 w-fit rounded bg-[#ffd9a6] px-3 py-1 text-2xl font-extrabold text-balance text-[#14181f] [word-break:auto-phrase]">
            {pick ? nameOf(pick) : old ? t.briefOld.noPick : t.noPick}
          </h2>
        </div>
        <ShareCard
          area={TODAY}
          className="absolute top-3 right-3 rounded-full bg-[#050c16d9]"
        />
        <div className="flex flex-col gap-3 bg-[#0b1018] p-4">
          {picked ? (
            <>
              <Numbers facts={picked} now={now} old={old} hero />
              <Sources facts={picked} now={now} old={old} />
            </>
          ) : (
            !old && (
              <p className="m-0">
                {t.noPickWhy(noPick ?? "too_few_reports", brief.reporting)}
              </p>
            )
          )}
        </div>
      </section>

      <p className="my-4 text-sm text-[#a9bdd0]">
        {old ? t.briefOld.order : t.briefOrder(brief.reporting, resorts.length)}
      </p>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {brief.resorts.map((s) => {
          const facts = factsOf(s.resortId);
          if (!facts) return null;
          const name = nameOf(s.resortId);
          return (
            <li key={s.resortId} data-brief-resort={s.resortId}>
              <Link
                href={`/?area=${s.resortId}`}
                aria-label={t.seeOnMap(name)}
                aria-describedby={`${closed.has(s.resortId) ? `brief-closed-${s.resortId} ` : ""}brief-${s.resortId}`}
                className="flex flex-col gap-2 rounded-xl border border-[#7fefff33] bg-[#0b1018] p-3 hover:border-[#7fefff]"
              >
                <span className="font-bold">
                  <span className="mr-2 text-[#a9bdd0] tabular-nums">
                    {places.indexOf(s.resortId) + 1 || "–"}
                  </span>
                  {name}
                  {closed.has(s.resortId) && (
                    <span
                      id={`brief-closed-${s.resortId}`}
                      data-closed
                      className="ml-2 rounded border border-[#a9bdd0] px-1.5 py-0.5 text-xs font-semibold text-[#a9bdd0]"
                    >
                      {t.closedNow}
                    </span>
                  )}
                </span>
                <div id={`brief-${s.resortId}`} className="flex flex-col gap-1">
                  <Numbers facts={facts} now={now} old={old} />
                  <Sources facts={facts} now={now} old={old} />
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
      <div className="mt-5 grid gap-2">
        <Link
          href="/cameras"
          className="flex min-h-12 items-center justify-center rounded-[14px] bg-[#7fefff] px-4 font-bold text-black"
        >
          {t.cameras}
        </Link>
        {map}
      </div>
      <p className="mt-4 mb-0 text-[11px] text-[#a9bdd0]">
        {t.runsLiftsCredit} © OpenStreetMap contributors, OpenSkiMap.{" "}
        {t.terrainCredit}{" "}
        {/* the licence wants this sentence as it is, in every language */}
        <span lang="en">
          produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and ©
          Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by
          the European Union and ESA; all rights reserved.
        </span>
      </p>
    </article>
  );
}
