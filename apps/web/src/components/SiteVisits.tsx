"use client";

import { Analytics, type BeforeSend } from "@vercel/analytics/next";

/**
 * The map's address holds where someone starts and searches, often the hotel they sleep in: only
 * the page leaves the browser. Our own browser tests are not visits.
 */
export const visit: BeforeSend = (event) => {
  if (navigator.webdriver) return null;
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + pathname };
};

export function SiteVisits() {
  return <Analytics beforeSend={visit} />;
}
