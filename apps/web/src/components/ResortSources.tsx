"use client";

import { useI18n } from "@/lib/i18n";

// Only http(s) URLs become links; any other text, e.g. "javascript:…", stays plain
const WEB_URL = /(https?:\/\/[^\s;,()]*[^\s;,().:'])/;

function SourceLink({ href }: { href: string }) {
  const { t } = useI18n();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all underline"
    >
      {href}
      <span className="sr-only"> {t.opensNewTab}</span>
    </a>
  );
}

function linkify(text: string) {
  return text.split(WEB_URL).map((part, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: the same URL can appear twice; parts never reorder
    i % 2 ? <SourceLink key={part + i} href={part} /> : part,
  );
}

/** Every page a resort's numbers come from, closed until asked. */
export function ResortSources({ statsSource }: { statsSource: string }) {
  const { t } = useI18n();
  const rows = [
    [t.walkTimeSource, "https://www.openstreetmap.org/copyright"],
    [t.kindReported, "https://www.hakubavalley.com/en/weather_en/"],
    [t.kindForecast, "https://weathernews.jp/ski/"],
    [t.kindModel, "https://open-meteo.com/"],
    [t.resortStats, statsSource],
  ];
  return (
    <details className="text-xs text-mute">
      <summary className="cursor-pointer py-2">{t.sources}</summary>
      <dl className="m-0 space-y-1">
        {rows.map(([what, where]) => (
          <div key={what}>
            <dt className="inline font-medium">{what}: </dt>
            <dd className="m-0 inline">{linkify(where)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
