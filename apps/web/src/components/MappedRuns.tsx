import { runColor, type SkiLineFeature } from "@/components/map/SkiLinesLayer";
import { useI18n } from "@/lib/i18n";
import { type Band, bands, runGroups } from "@/lib/run-groups";

export function MappedRuns({
  lines,
  selected,
  onPick,
}: {
  lines: SkiLineFeature[];
  selected?: Band;
  onPick: (band?: Band) => void;
}) {
  const ja = useI18n().locale === "ja";
  const groups = runGroups(lines);
  const total = Object.values(groups).flat().length;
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
        {ja ? "コース別の営業状況は不明" : "Individual opening status unknown"}
      </span>
      <div className="mt-1 flex flex-wrap gap-1">
        {bands.map(
          ([band, d, en, jp]) =>
            groups[band].length > 0 && (
              <button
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
                {ja ? jp : en} {groups[band].length}
              </button>
            ),
        )}
        {selected && (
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
