"use client";

import type { SortKey } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { type RankOptions, SORT_KEYS } from "@/lib/url-state";

const MAX_WALK_OPTIONS = [10, 15, 20, 30, 45];

export function SortControls({
  value,
  onChange,
}: {
  value: RankOptions;
  onChange: (next: RankOptions) => void;
}) {
  const { t } = useI18n();
  const sortLabels: Record<(typeof SORT_KEYS)[number], string> = {
    new_snow: t.newSnow24h,
    snow_depth: t.sortDepth,
    walk_time: t.sortNearest,
    lifts_open: t.sortLiftsOpen,
  };
  const set = (patch: Partial<RankOptions>) => onChange({ ...value, ...patch });
  return (
    <div className="grid grid-cols-2 gap-2 text-sm">
      <div className="flex flex-col gap-1">
        <label htmlFor="sort-by" className="font-medium">
          {t.sortBy}
        </label>
        <select
          id="sort-by"
          className="rounded-md border bg-background px-2 py-1.5"
          value={value.sort}
          onChange={(e) => set({ sort: e.target.value as SortKey })}
        >
          {SORT_KEYS.map((key) => (
            <option key={key} value={key}>
              {sortLabels[key]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="max-walk" className="font-medium">
          {t.maxWalk}
        </label>
        <select
          id="max-walk"
          className="rounded-md border bg-background px-2 py-1.5"
          value={value.maxWalkMin ?? ""}
          onChange={(e) =>
            set({ maxWalkMin: e.target.value ? Number(e.target.value) : null })
          }
        >
          <option value="">{t.any}</option>
          {MAX_WALK_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {t.minutesOnly(m)}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="col-span-2 m-0 flex flex-wrap gap-x-4 border-0 p-0">
        <legend className="sr-only">{t.filtersLabel}</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.nightSkiing}
            onChange={(e) => set({ nightSkiing: e.target.checked })}
          />
          {t.nightSkiing}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.hvPass}
            onChange={(e) => set({ hvPass: e.target.checked })}
          />
          {t.hakubaValleyPass}
        </label>
      </fieldset>
    </div>
  );
}
