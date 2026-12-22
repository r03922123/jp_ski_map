"use client";

import { useEffect, useId, useMemo, useRef } from "react";
import { useBackToClose } from "@/lib/back-close";
import { useI18n } from "@/lib/i18n";
import { savedStore } from "@/lib/saved-places";
import { decodeImport, importList, importSummary } from "@/lib/saved-share";

const PREVIEW = 8;

/** Opened from a shared `#import=` link; nothing is stored until the user confirms. */
export function ImportDialog({
  code,
  onDone,
}: {
  code: string;
  /** Called with what was added (T5: shown in Saved), or null when nothing was */
  onDone: (added: string | null) => void;
}) {
  const { t } = useI18n();
  const result = useMemo(() => decodeImport(code, t), [code, t]);
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useBackToClose(true, () => onDone(null));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 md:items-center">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[80dvh] w-full max-w-sm flex-col gap-3 overflow-y-auto rounded-t-2xl bg-background p-4 pb-[calc(1rem+var(--safe-bottom))] shadow-xl outline-none md:rounded-2xl md:pb-4"
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone(null);
        }}
      >
        {result.ok ? (
          <>
            <h2 id={titleId} className="font-semibold">
              {t.importTitle(result.list.places.length, result.list.name)}
            </h2>
            <ul className="flex flex-col gap-1 text-sm">
              {result.list.places.slice(0, PREVIEW).map((p) => (
                <li key={p.id} className="truncate">
                  · {p.name}
                </li>
              ))}
              {result.list.places.length > PREVIEW && (
                <li className="text-muted-foreground">
                  {t.andMore(result.list.places.length - PREVIEW)}
                </li>
              )}
            </ul>
            <p className="text-xs text-muted-foreground">{t.importNote}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-full border px-4 py-1.5 text-sm"
                onClick={() => onDone(null)}
              >
                {t.cancelWord}
              </button>
              <button
                type="button"
                className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground"
                onClick={() => {
                  const before = savedStore.getSnapshot();
                  savedStore.update((s) => importList(s, result.list));
                  onDone(
                    importSummary(
                      before,
                      savedStore.getSnapshot(),
                      result.list,
                      t,
                    ),
                  );
                }}
              >
                {t.addToSaved}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id={titleId} className="font-semibold">
              {t.importFailed}
            </h2>
            <p role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
            <button
              type="button"
              className="self-end rounded-full border px-4 py-1.5 text-sm"
              onClick={() => onDone(null)}
            >
              {t.closeWord}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
