"use client";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** In a value's place until its answer is in. "—" is kept for what nobody reported. */
export function Waiting({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <span data-waiting-value="" className="inline-flex align-middle">
      <span
        aria-hidden="true"
        className={cn(
          "h-3 w-7 rounded-sm bg-current opacity-15 motion-safe:animate-pulse",
          className,
        )}
      />
      <span className="sr-only">{t.loadingWord}</span>
    </span>
  );
}
