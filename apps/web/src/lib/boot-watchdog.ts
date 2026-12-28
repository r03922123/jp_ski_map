/**
 * React starts only once every chunk named in the HTML has run. When one fails, nothing of the
 * app is there to say so, not even error.tsx, and the page stays on "Loading the mountains…"
 * (issue #312, R1). This watches from the HTML itself: it reloads once, then shows a way to.
 */

declare global {
  interface Window {
    /** Set once the app runs: from there on errors are React's to show. */
    __hakubaStarted?: boolean;
  }
}

export const RELOADED_KEY = "hakuba:boot-reloaded";

/**
 * Seconds without a sign of life, counted while the tab is visible. A busy main thread doesn't
 * count them, nor does a phone asleep. SPEC-web-app v1.43 has the slow loads they were set by.
 */
export const BOOT_LIMITS = {
  /** After the last chunk that arrived, while the page still loads. */
  stalled: 60,
  /** After the page's load event, when every chunk has arrived or failed. */
  loaded: 20,
};

export function markStarted() {
  window.__hakubaStarted = true;
}

/**
 * Sent to the browser as text (toString), so it can use nothing from outside its own body,
 * and keeps to syntax that old browsers read.
 */
function watch(key: string, limits: typeof BOOT_LIMITS) {
  // the layout is every page's, but only the map is nothing without its scripts
  if (location.pathname !== "/") return;
  let failed = false;
  let loaded = false;
  let quiet = 0;
  let screen: HTMLElement | null = null;

  const isChunk = (el: EventTarget | null) =>
    el instanceof HTMLScriptElement && el.src.indexOf("/_next/static/") > 0;

  function reloadedBefore() {
    try {
      if (sessionStorage.getItem(key)) return true;
      sessionStorage.setItem(key, "1");
      // no memory of the reload would mean reloading for ever
      return sessionStorage.getItem(key) !== "1";
    } catch {
      return true;
    }
  }

  function show() {
    screen = document.createElement("div");
    screen.setAttribute("role", "alert");
    screen.setAttribute("data-boot-failed", "");
    screen.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;box-sizing:border-box;text-align:center;background:#0f172a;color:#f8fafc;font:16px/1.5 system-ui,sans-serif";
    screen.innerHTML =
      '<p style="margin:0;font-size:20px;font-weight:600">The map didn’t load</p>' +
      '<p style="margin:0">Check your connection, then reload.</p>' +
      '<p lang="ja" style="margin:12px 0 0;font-size:20px;font-weight:600">地図を読み込めませんでした</p>' +
      '<p lang="ja" style="margin:0"><span style="display:inline-block">通信状況を確認して、</span><span style="display:inline-block">再読み込みしてください。</span></p>' +
      '<button type="button" style="margin-top:16px;min-height:48px;padding:0 28px;border:0;border-radius:24px;background:#f8fafc;color:#0f172a;font:600 16px system-ui,sans-serif;cursor:pointer">Reload · <span lang="ja">再読み込み</span></button>';
    document.body.appendChild(screen);
    const button = screen.querySelector("button");
    if (button) {
      button.onclick = () => location.reload();
      button.focus();
    }
  }

  // neither event bubbles, so both are caught on their way down
  window.addEventListener(
    "error",
    (e) => {
      if (isChunk(e.target)) failed = true;
    },
    true,
  );
  document.addEventListener(
    "load",
    (e) => {
      if (isChunk(e.target)) quiet = 0;
    },
    true,
  );
  window.addEventListener("load", () => {
    loaded = true;
    quiet = 0;
  });
  // this script waits for the stylesheet above it: a chunk may have been refused by then
  for (const e of performance.getEntriesByType(
    "resource",
  ) as PerformanceResourceTiming[])
    if (e.initiatorType === "script" && e.responseStatus >= 400) failed = true;

  const timer = setInterval(() => {
    if (window.__hakubaStarted) {
      clearInterval(timer);
      // a load that was only very slow: the app is here after all
      screen?.remove();
      try {
        sessionStorage.removeItem(key);
      } catch {}
      return;
    }
    if (screen) return;
    if (!document.hidden) quiet++;
    if (!failed && quiet < (loaded ? limits.loaded : limits.stalled)) return;
    // offline, a reload could swap this page for the browser's own error
    if (navigator.onLine === false || reloadedBefore()) show();
    else {
      clearInterval(timer);
      location.reload();
    }
  }, 1000);
}

export const BOOT_WATCHDOG = `(${watch.toString()})(${JSON.stringify(RELOADED_KEY)},${JSON.stringify(BOOT_LIMITS)})`;
