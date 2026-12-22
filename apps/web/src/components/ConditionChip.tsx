"use client";

import type { Surface } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** The snow surface in one word, only when someone reported it: no report, no chip. */
export function ConditionChip({
  surface,
}: {
  surface: Surface | null | undefined;
}) {
  const { t } = useI18n();
  if (!surface) return null;
  return (
    <span
      data-condition-chip={surface}
      className="inline-flex shrink-0 rounded-full bg-[#e3edf9] px-3 py-1.5 text-[13px] leading-none font-semibold text-[#134c9f]"
    >
      {t.surfaces[surface]}
    </span>
  );
}
