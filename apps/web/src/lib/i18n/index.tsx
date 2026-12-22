"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { en, type Messages } from "./en";
import { ja } from "./ja";

/**
 * Extensible locale registry: adding 繁體中文 ("zh-TW") later only requires
 * adding a dictionary file and extending this map—no component refactors.
 */
export type { Messages };
export type Locale = "en" | "ja";

const DICTIONARIES: Record<Locale, Messages> = { en, ja };
const STORAGE_KEY = "hakuba:locale";

export type I18nValue = {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Messages;
  /** Pick localized name for bilingual catalog records (fallback to en). */
  placeName: (name: { en: string; ja?: string | null }) => string;
};

const I18nContext = createContext<I18nValue>({
  locale: "en",
  setLocale: () => {},
  t: en,
  placeName: (n) => n.en,
});

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "ja" || raw === "en") return raw;
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    const stored = readStoredLocale();
    setLocaleState(stored);
    document.documentElement.lang = stored;
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: DICTIONARIES[locale],
      placeName: (name) => (locale === "ja" && name.ja ? name.ja : name.en),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
