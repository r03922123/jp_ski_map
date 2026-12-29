"use client";

import { Download, MountainSnow } from "lucide-react";
import { useEffect, useState } from "react";
import { LanguageToggle } from "@/components/LanguageToggle";
import { useI18n } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";

const copy = {
  en: {
    hint: "Before leaving your hotel, switch to airplane mode and reopen the map to check it works.",
    scope:
      "Hakuba terrain and data files on this device. Street tiles depend on where you browsed. Reload the map and open your route online first.",
    save: "Save again",
    saving: "Saving…",
    checking: "Checking files…",
    empty: "No files saved",
    missing: "Missing",
    unknown: "Save date unknown",
    saved: "Saved on this device",
    partial:
      "Some files could not be updated. Earlier copies may still be shown.",
    unavailable:
      "This browser could not check offline storage. Allow site data and try again.",
    offline: "Reconnect to save again.",
    complete: "Files saved.",
    files: {
      "/api/resorts": "Resorts",
      "/api/bus/map": "Bus lines and stops",
      "/api/bus/season": "Bus season dates",
      "/api/weather": "Weather",
      "/api/snow/resorts": "Snow reports",
      "/api/snow/ski-days": "Ski forecast",
      "/api/elevation-profiles": "Height profiles",
      "/map/hakuba-dem-v1.pmtiles": "Terrain heights",
      "/map/hakuba-shade-v1.pmtiles": "Hill shading",
    },
  },
  ja: {
    hint: "ホテルを出る前に機内モードに切り替えて地図を開き直し、使えることを確認してください。",
    scope:
      "この端末に保存した白馬の地形とデータです。道路地図は閲覧した範囲によります。オンラインで地図を再読み込みして経路を開いてください。",
    save: "もう一度保存",
    saving: "保存中…",
    checking: "確認中…",
    empty: "保存されたファイルはありません",
    missing: "未保存",
    unknown: "保存日時不明",
    saved: "この端末に保存済み",
    partial:
      "一部を更新できませんでした。以前のデータが表示される場合があります。",
    unavailable:
      "保存状況を確認できません。サイトデータを許可してから、もう一度お試しください。",
    offline: "再保存するにはネットワークに接続してください。",
    complete: "保存しました。",
    files: {
      "/api/resorts": "スキー場",
      "/api/bus/map": "バス路線と停留所",
      "/api/bus/season": "バス運行期間",
      "/api/weather": "天気",
      "/api/snow/resorts": "積雪情報",
      "/api/snow/ski-days": "スキー予報",
      "/api/elevation-profiles": "標高プロフィール",
      "/map/hakuba-dem-v1.pmtiles": "地形の標高",
      "/map/hakuba-shade-v1.pmtiles": "地形の陰影",
    },
  },
};

type Pack = {
  files: {
    url: keyof typeof copy.en.files;
    bytes: number;
    savedAt: string | null;
  }[];
  failed: boolean;
};

async function inspect(retry: boolean): Promise<Pack> {
  const { port1, port2 } = new MessageChannel();
  const deadline = AbortSignal.timeout(60000);
  try {
    const result = new Promise<Pack>((resolve, reject) => {
      deadline.onabort = () => reject(deadline.reason);
      port1.onmessage = ({ data }) =>
        data ? resolve(data) : reject(new Error("Storage unavailable"));
      navigator.serviceWorker
        .register(`/sw.js?build=${process.env.NEXT_PUBLIC_BUILD_ID}`)
        .then(() => navigator.serviceWorker.ready)
        .then((reg) =>
          reg.active?.postMessage({ type: "HAKUBA_PACK", retry }, [port2]),
        )
        .catch(reject);
    });
    return await result;
  } finally {
    deadline.onabort = null;
    port1.close();
  }
}

function size(bytes: number) {
  return bytes < 1_000_000
    ? `${Math.ceil(bytes / 1000)} kB`
    : `${(bytes / 1_000_000).toFixed(2)} MB`;
}

export default function OfflinePage() {
  const { locale, t } = useI18n();
  const words = copy[locale];
  const offline = useOffline();
  const [pack, setPack] = useState<Pack>();
  const [state, setState] = useState<
    "checking" | "saving" | "error" | "ready" | "done"
  >("checking");
  useEffect(() => {
    let current = true;
    inspect(false)
      .then((result) => {
        if (current) {
          setPack(result);
          setState("ready");
        }
      })
      .catch(() => {
        if (current) setState("error");
      });
    return () => {
      current = false;
    };
  }, []);
  async function save() {
    setState("saving");
    try {
      setPack(await inspect(true));
      setState("done");
    } catch {
      setState("error");
    }
  }
  const bytes = pack?.files.reduce((n, file) => n + file.bytes, 0) ?? 0;
  const partial = pack?.failed || pack?.files.some((file) => !file.bytes);
  const date = new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "Asia/Tokyo",
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-xl space-y-4 px-4 pt-[calc(1rem+var(--safe-top,0px))] pb-[calc(2rem+var(--safe-bottom,0px))]">
        <header className="flex items-center justify-between">
          <a
            href="/"
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary"
          >
            <MountainSnow aria-hidden />
            {t.appTitle}
          </a>
          <LanguageToggle />
        </header>
        <h1 className="text-2xl font-bold">{t.offlinePack}</h1>
        <p className="text-sm">{words.hint}</p>
        <button
          type="button"
          data-save-pack
          disabled={offline || state === "checking" || state === "saving"}
          onClick={save}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-white disabled:opacity-60"
        >
          <Download size={18} aria-hidden />
          {state === "saving" ? words.saving : words.save}
        </button>
        <output data-pack-state={state} className="block text-sm">
          {state === "error"
            ? words.unavailable
            : state === "checking"
              ? words.checking
              : offline
                ? words.offline
                : state === "done"
                  ? partial
                    ? words.partial
                    : words.complete
                  : null}
        </output>
        {pack && (
          <section className="rounded-2xl bg-white px-4 py-2 shadow-sm">
            <h2 className="flex justify-between gap-2 py-3 font-bold">
              {bytes ? words.saved : words.empty}
              <span data-pack-size>{size(bytes)}</span>
            </h2>
            <ul>
              {pack.files.map((file) => (
                <li
                  key={file.url}
                  data-pack-file={file.url}
                  className="flex items-center justify-between gap-3 border-t py-2 text-sm"
                >
                  <div>
                    {words.files[file.url] ?? file.url}
                    {file.bytes > 0 && (
                      <div className="text-xs text-slate-600">
                        {file.savedAt ? (
                          <time dateTime={file.savedAt}>
                            {date.format(new Date(file.savedAt))} JST
                          </time>
                        ) : (
                          words.unknown
                        )}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {file.bytes ? size(file.bytes) : words.missing}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="text-sm text-slate-700">{words.scope}</p>
      </div>
    </main>
  );
}
