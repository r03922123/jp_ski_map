"use client";

import { useI18n } from "@/lib/i18n";

/** `compact`: on phones only the other language's button shows, so the map keeps the row. */
export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  const small = compact
    ? "max-md:min-h-11 max-md:min-w-11 max-md:px-1 max-md:aria-pressed:hidden"
    : "";
  return (
    <fieldset
      aria-label={t.langLabel}
      data-lang-toggle
      className={`m-0 inline-flex items-center rounded-full border border-border bg-card/95 p-0.5 text-xs font-semibold shadow-sm backdrop-blur-sm ${compact ? "max-md:p-0" : ""}`}
    >
      <button
        type="button"
        aria-pressed={locale === "en"}
        onClick={() => setLocale("en")}
        className={`min-h-8 rounded-full px-2.5 transition-colors ${small} ${
          locale === "en"
            ? "bg-primary text-primary-foreground"
            : "text-foreground hover:bg-muted"
        }`}
      >
        {t.langEn}
      </button>
      <button
        type="button"
        aria-pressed={locale === "ja"}
        onClick={() => setLocale("ja")}
        className={`min-h-8 rounded-full px-2.5 transition-colors ${small} ${
          locale === "ja"
            ? "bg-primary text-primary-foreground"
            : "text-foreground hover:bg-muted"
        }`}
      >
        {t.langJa}
      </button>
    </fieldset>
  );
}
