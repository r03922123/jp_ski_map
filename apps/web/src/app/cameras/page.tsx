"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, MountainSnow, Play, X } from "lucide-react";
import { useState } from "react";
import { LanguageToggle } from "@/components/LanguageToggle";
import { CameraFeed } from "@/components/LiveCamCard";
import { resortsQuery } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function CamerasPage() {
  const { t, locale, placeName } = useI18n();
  const { data, isPending, isError, refetch } = useQuery(resortsQuery);
  const [active, setActive] = useState<string | null>(null);
  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-4xl space-y-4 px-4 pt-[calc(1rem+var(--safe-top,0px))] pb-[calc(2rem+var(--safe-bottom,0px))]">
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
        <h1 className="text-2xl font-bold">{t.cameras}</h1>
        <p className="text-sm">
          {locale === "ja"
            ? "再生ボタンを押すと動画を読み込みます。矢印のリンクは別のサイトで開きます。"
            : "Tap play to load a video. Arrows open camera pages on other sites."}
        </p>
        {isPending && <output>{t.loadingWord}</output>}
        {isError && (
          <button
            type="button"
            className="min-h-11 rounded-lg bg-white px-4"
            onClick={() => refetch()}
          >
            {t.tryAgain}
          </button>
        )}
        <div className="grid items-start gap-4 md:grid-cols-2">
          {data?.map((resort) => (
            <section
              key={resort.id}
              data-camera-resort={resort.id}
              className="min-w-0 rounded-2xl bg-white p-4 shadow-sm"
            >
              <h2 className="mb-2 text-lg font-bold">
                {placeName(resort.name)}
              </h2>
              {!resort.liveCameras?.length && (
                <p className="text-sm text-muted-foreground">
                  {locale === "ja"
                    ? "カメラの登録はありません"
                    : "No cameras listed"}
                </p>
              )}
              {resort.liveCameras?.map((cam) => {
                const id = `${resort.id}:${cam.url}`;
                const open = active === id;
                const style =
                  "flex w-full min-h-11 items-center gap-2 border-t py-2 text-left text-sm font-semibold text-primary";
                if (cam.kind === "webpage")
                  return (
                    <a
                      key={id}
                      className={style}
                      href={cam.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ArrowUpRight size={16} aria-hidden />
                      {cam.label}
                    </a>
                  );
                const Icon = open ? X : Play;
                return (
                  <div key={id}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setActive(open ? null : id)}
                      className={style}
                    >
                      <Icon size={16} aria-hidden />
                      {cam.label}
                    </button>
                    {open && (
                      <div className="space-y-2 pb-2">
                        <CameraFeed cam={cam} resort={resort} />
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
