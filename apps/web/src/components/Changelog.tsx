"use client";

import { MountainSnow } from "lucide-react";
import Link from "next/link";
import { LanguageToggle } from "@/components/LanguageToggle";
import { CHANGELOG_URL, type ChangelogRelease, inline } from "@/lib/changelog";
import { useI18n } from "@/lib/i18n";

/** One line, in Japanese where there is one. */
function Words({ text, ja }: { text: string; ja: string | null }) {
  const { locale } = useI18n();
  const japanese = locale === "ja" && ja !== null;
  return (
    <span lang={japanese ? "ja" : "en"}>
      {inline(japanese ? ja : text).map((part, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed text
        const key = i;
        if (part.as === "strong") return <strong key={key}>{part.text}</strong>;
        if (part.as === "code")
          return (
            <code key={key} className="rounded bg-slate-100 px-1 text-[0.9em]">
              {part.text}
            </code>
          );
        if (part.as === "link")
          return (
            <a
              key={key}
              href={part.href}
              className="text-primary underline underline-offset-2"
            >
              {part.text}
            </a>
          );
        return part.text;
      })}
    </span>
  );
}

export function Changelog({ releases }: { releases: ChangelogRelease[] }) {
  const { t, locale } = useI18n();
  const dayOf = (date: string) =>
    new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(date));
  const untranslated = releases.some(
    (r) =>
      (r.title && !r.titleJa) ||
      r.groups.some((g) => g.items.some((i) => i.ja === null)),
  );
  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-2xl px-4 pt-[calc(2rem+var(--safe-top,0px))] pb-[calc(2rem+var(--safe-bottom,0px))]">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary"
          >
            <MountainSnow aria-hidden /> {t.appTitle}
          </Link>
          <LanguageToggle />
        </div>
        <h1 className="mt-7 text-3xl font-bold tracking-tight">
          {t.changelog}
        </h1>
        <p className="mt-3 text-slate-700">
          {t.changelogIntro}
          {untranslated && t.changelogEnglish}
        </p>
        {releases.map((release) => (
          <section
            key={release.date ?? "unreleased"}
            data-release={release.date ?? "unreleased"}
            className="mt-6 rounded-3xl bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-bold">
              {release.date ? (
                <time dateTime={release.date}>{dayOf(release.date)}</time>
              ) : (
                t.changelogUnreleased
              )}
            </h2>
            {release.title && (
              <p className="text-slate-700">
                <Words text={release.title} ja={release.titleJa} />
              </p>
            )}
            {release.groups.map((group) => (
              <div key={group.kind}>
                <h3 className="mt-4 text-sm font-semibold text-slate-600">
                  {t.changelogKinds[group.kind] ?? group.kind}
                </h3>
                <ul className="mt-1 list-disc space-y-2 pl-5 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
                  {group.items.map((item) => (
                    <li key={item.text} className={item.depth ? "ml-5" : ""}>
                      <Words text={item.text} ja={item.ja} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
        <a
          href={CHANGELOG_URL}
          className="mt-4 inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-2"
        >
          {t.changelogSource}
        </a>
      </div>
    </main>
  );
}
