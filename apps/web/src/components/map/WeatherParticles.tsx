"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { Resort, WeatherSnapshot } from "@/lib/api";
import { type WeatherKind, weatherKindOf } from "@/lib/weather-ui";

const PARTICLES_PER_RESORT = 10;

type ResortZone = {
  lng: number;
  lat: number;
  kind: WeatherKind;
  windVx: number;
};

/**
 * Localized pixel-art weather particle system rendered strictly over each ski resort's
 * projected map position (object-pooled, fixed-timestep, off-screen culled).
 */
export function WeatherParticles({
  mapRef,
  mapReady,
  resorts,
  weather,
}: {
  mapRef: RefObject<MapRef | null>;
  mapReady: boolean;
  resorts: Resort[];
  weather: WeatherSnapshot | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!mapReady || !weather || resorts.length === 0) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const byId = new Map(weather.resorts.map((w) => [w.resortId, w]));
    const zones: ResortZone[] = [];
    for (const r of resorts) {
      const w = byId.get(r.id);
      if (!w) continue;
      const { lat, lng } = r.accessPoints[0].coord;
      const windDir = w.windDirDeg ?? 270;
      const windSpd = w.windSpeedMs ?? 2;
      const driftRad = ((windDir + 180) * Math.PI) / 180;
      const kind = weatherKindOf(w.weatherCode);
      // Only spawn precipitation particles when it is actually snowing or raining
      if (kind !== "snow" && kind !== "rain") continue;
      zones.push({
        lng,
        lat,
        kind,
        windVx: Math.sin(driftRad) * Math.min(windSpd, 10) * 5,
      });
    }
    if (zones.length === 0) return;

    let raf = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent?.clientWidth ?? window.innerWidth;
      height = parent?.clientHeight ?? window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
    };
    resize();
    window.addEventListener("resize", resize);

    // Pre-allocated typed-array pool in local offset coords [-1..1] around each resort
    const total = zones.length * PARTICLES_PER_RESORT;
    const ox = new Float32Array(total);
    const oy = new Float32Array(total);
    const pSize = new Float32Array(total);
    const pSpeed = new Float32Array(total);
    const pPhase = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      ox[i] = (Math.random() - 0.5) * 2;
      oy[i] = (Math.random() - 0.5) * 2;
      pSize[i] = Math.random() < 0.35 ? 3 : 2;
      pSpeed[i] = 0.35 + Math.random() * 0.45;
      pPhase[i] = Math.random() * Math.PI * 2;
    }

    let lastTime = performance.now();
    let elapsed = 0;

    const frame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      const map = mapRef.current;
      if (map) {
        const zoom = map.getZoom();
        // Localized weather radius over each resort (clamped 26..88 px)
        const radius = Math.max(26, Math.min(88, 36 * 2 ** (zoom - 11)));

        for (let zIdx = 0; zIdx < zones.length; zIdx++) {
          const z = zones[zIdx];
          const pt = map.project([z.lng, z.lat]);
          // Offset slightly above the resort marker
          const cx = pt.x;
          const cy = pt.y - radius * 0.45;

          // Frustum culling: skip resorts outside the viewport
          if (
            cx + radius < 0 ||
            cx - radius > width ||
            cy + radius < 0 ||
            cy - radius > height
          ) {
            continue;
          }

          const base = zIdx * PARTICLES_PER_RESORT;
          const speedScale = z.kind === "rain" ? 2.4 : 1;

          for (let j = 0; j < PARTICLES_PER_RESORT; j++) {
            const i = base + j;
            const sway =
              z.kind === "rain" ? 0 : Math.sin(elapsed * 2 + pPhase[i]) * 0.25;
            ox[i] += (z.windVx / radius + sway) * dt;
            oy[i] += pSpeed[i] * speedScale * dt;

            // Respawn inside the resort's circular zone
            if (oy[i] > 1 || ox[i] * ox[i] + oy[i] * oy[i] > 1.15) {
              const angle = Math.random() * Math.PI;
              ox[i] = Math.cos(angle) * (0.2 + Math.random() * 0.7);
              oy[i] = -0.85 - Math.random() * 0.15;
            }

            const x = Math.round(cx + ox[i] * radius);
            const y = Math.round(cy + oy[i] * radius);
            const s = pSize[i];

            if (z.kind === "rain") {
              ctx.fillStyle = "rgba(56, 189, 248, 0.7)";
              ctx.fillRect(x, y, 2, s * 2.5);
            } else if (z.kind === "snow") {
              ctx.fillStyle =
                i % 2 === 0
                  ? "rgba(186, 230, 253, 0.95)"
                  : "rgba(255, 255, 255, 0.95)";
              ctx.fillRect(x, y, s, s);
            } else if (z.kind === "clear") {
              ctx.fillStyle =
                i % 2 === 0
                  ? "rgba(246, 213, 92, 0.65)"
                  : "rgba(255, 255, 255, 0.7)";
              ctx.fillRect(x, y, 2, 2);
            } else {
              ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
              ctx.fillRect(x, y, 2, 2);
            }
          }
        }
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [mapRef, mapReady, resorts, weather]);

  if (!mapReady || !weather) return null;

  return (
    <canvas
      ref={canvasRef}
      data-weather-particles
      className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
    />
  );
}
