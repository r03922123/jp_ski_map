"use client";

import { cn } from "cn";
import type { ReactNode } from "react";
import type { Coord } from "@/lib/api";
import { directionsUrl, restaurantsUrl } from "@/lib/google-maps";
import { useI18n } from "@/lib/i18n";

/**
 * What we have no data for, one tap away in Google Maps: restaurants near a resort or a hotel,
 * and the way there by any means (SPEC-web-app v1.53, ADR-0010). Links only: nothing of
 * Google's is loaded or shown here.
 */
export function GoogleMapsLinks({
  coord,
  className,
}: {
  coord: Coord;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      data-google-maps
      className={cn(
        "flex flex-wrap items-center gap-x-3.5 text-[13px]",
        className,
      )}
    >
      <span className="text-muted-foreground">{t.openInGoogleMaps}</span>
      <MapsLink href={restaurantsUrl(coord)}>{t.nearbyRestaurants}</MapsLink>
      <MapsLink href={directionsUrl(coord)}>{t.directions}</MapsLink>
    </div>
  );
}

function MapsLink({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2"
    >
      {children} ↗
      <span className="sr-only">
        {" "}
        {t.openInGoogleMaps} {t.opensNewTab}
      </span>
    </a>
  );
}
