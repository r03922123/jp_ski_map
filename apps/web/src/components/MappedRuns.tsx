import { runColor, type SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { confirmed, type Report } from "@/lib/course-report";
import { useI18n } from "@/lib/i18n";
import { type Band, bands, runGroups } from "@/lib/run-groups";
import { trailMaps } from "@/lib/trail-maps";

export function MappedRuns({
  report,
  now,
  lines,
  selected,
  onPick,
}: {
  report?: Report | null;
  now: number;
  lines: SkiLineFeature[];
  selected?: Band;
  onPick: (band?: Band) => void;
}) {
  const ja = useI18n().locale === "ja";
  const groups = runGroups(lines);
  const total = Object.values(groups).flat().length;
  const pilot = lines[0]?.properties.resortId === "iwatake";
  const live =
    pilot && report
      ? confirmed(Object.values(groups).flat(), report, now)
      : null;
  if (!total)
    return (
      <p className="m-0 text-sm">
        {ja ? "コース地図データなし" : "Mapped runs unavailable"}
      </p>
    );
  return (
    <section className="text-sm" data-mapped-runs>
      <strong>
        {ja ? `地図上のコース ${total}本` : `Mapped runs · ${total}`}
      </strong>
      <span>
        {" "}
        ·{" "}
        {live
          ? ja
            ? "滑走可確認済み / 地図上"
            : "Confirmed open / mapped"
          : ja
            ? "コース別の営業状況は不明"
            : "Individual opening status unknown"}
        {pilot && (
          <a
            className="ml-1 inline-flex min-h-11 items-center underline"
            href={trailMaps.iwatake}
            target="_blank"
            rel="noopener noreferrer"
          >
            {ja ? "公式コース状況" : "Official course status"}{" "}
            {live &&
              report &&
              `${report.at.slice(0, 16).replace("T", " ")} JST`}{" "}
            ↗
          </a>
        )}
      </span>
      <div className="mt-1 flex flex-wrap gap-1">
        {bands.map(([band, d, en, jp]) => {
          const ids = groups[band];
          const status = live && report && confirmed(ids, report, now);
          const count = status?.open.length ?? 0;
          const unknown = status?.unknown ?? ids.length;
          return (
            groups[band].length > 0 && (
              <button
                disabled={!!live && !count}
                key={band}
                type="button"
                aria-pressed={selected === band}
                onClick={() => onPick(band)}
                className="flex min-h-11 items-center gap-1 rounded-xl bg-slate-100 px-2 font-semibold text-slate-900 aria-pressed:ring-2 aria-pressed:ring-blue-700"
              >
                <span
                  className="size-3 rounded-full"
                  style={{ backgroundColor: runColor(d) }}
                />
                {ja ? jp : en}{" "}
                {live
                  ? `${count}/${ids.length} · ${ja ? "不明" : "unknown"} ${unknown}`
                  : ids.length}
              </button>
            )
          );
        })}
        {(selected || live) && (
          <button
            type="button"
            className="min-h-11 px-2 font-bold underline"
            onClick={() => onPick()}
          >
            {ja ? "全コースを表示" : "Show all runs"}
          </button>
        )}
      </div>
    </section>
  );
}
