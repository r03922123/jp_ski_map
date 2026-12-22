"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { resortsQuery } from "@/lib/api";
import { formatDistance } from "@/lib/format";
import { earnVisit } from "@/lib/game/stamp-moment";
import { checkIn } from "@/lib/game/stamps";
import { worldNumbers } from "@/lib/game/worlds";
import { useI18n } from "@/lib/i18n";

type Status = "idle" | "locating" | string;

/**
 * Check in at a resort (SPEC-progression): one GPS reading, asked for by this tap and
 * never in the background. The reading is compared and dropped; only the day is kept.
 */
export function CheckInButton({ resortId }: { resortId: string }) {
  const { t, placeName } = useI18n();
  const resorts = useQuery(resortsQuery);
  const [status, setStatus] = useState<Status>("idle");
  const resort = resorts.data?.find((r) => r.id === resortId);
  if (!resort || !resorts.data) return null;
  const world = worldNumbers(resorts.data).get(resortId) ?? 0;

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setStatus(t.noGeolocation);
      return;
    }
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const result = checkIn(resort, {
          coord: { lat: p.coords.latitude, lng: p.coords.longitude },
          accuracyM: p.coords.accuracy,
        });
        if (!result.ok) {
          setStatus(
            result.reason === "far"
              ? t.tooFar(
                  formatDistance(result.distanceM),
                  placeName(resort.name),
                )
              : t.imprecise,
          );
          return;
        }
        const { stamped, visited } = earnVisit(resort, world);
        setStatus(
          // the stamp moment announces the stamp itself; saying it here too doubled it
          stamped ? t.checkedIn : visited ? t.visitLogged : t.alreadyCheckedIn,
        );
      },
      (e) =>
        setStatus(
          e.code === e.PERMISSION_DENIED ? t.locationOff : t.locationFailed,
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={locate}
        disabled={status === "locating"}
        className="rounded-full border bg-card px-3 py-0.5 shadow-sm active:shadow-none disabled:opacity-60"
      >
        {t.checkIn}
      </button>
      <output className="text-muted-foreground">
        {status === "locating" ? t.findingYou : status === "idle" ? "" : status}
      </output>
    </div>
  );
}
