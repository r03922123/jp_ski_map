"use client";

import type { ElevationProfile as Profile } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  allClear,
  LABEL_HEIGHT,
  type Label,
  pinAt,
  placeLabels,
  ridgeLines,
  slopeLine,
  WIDTH,
  type XY,
} from "@/lib/slope-pins";

export type SlopePin = {
  key: string;
  elevationM: number;
  /** its place on the slope is a guess: the line is dashed, and a note says so */
  heightUnknown?: boolean;
  value: string;
  note: string;
  /** "old": older than 90 minutes */
  kind: "reported" | "model" | "place" | "old";
};

const COLOUR = {
  reported: "var(--color-reported)",
  model: "var(--color-model)",
  place: "var(--color-ink)",
  old: "var(--color-mute)",
};

// Japanese characters are about twice as wide as Latin ones at the same size
const textWidth = (text: string, px: number) =>
  [...text].reduce((w, c) => w + (c > "\u2e80" ? px : px * 0.56), 0);

const d = (pts: XY[], bottom: number) =>
  `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}V${bottom}H0Z`;

const FULL = { top: 26, bottom: 172 };
const THUMB = { top: 8, bottom: 62 };

/**
 * The resort from the side, summit on the left: the ground itself against the sky, with each
 * number pinned at its own height. Drawn in the card's white, so the page grows out of the
 * mountain. Without `pins` it is the small version.
 */
export function ElevationProfile({
  profile,
  pins,
  freezingM,
}: {
  profile: Profile;
  pins?: SlopePin[];
  freezingM?: number | null;
}) {
  const { t } = useI18n();
  const frame = pins ? FULL : THUMB;
  const line = slopeLine(profile, frame);
  const freezingY =
    freezingM == null ? null : pinAt(profile, freezingM, frame).y;
  const layOut = (shown: SlopePin[]) => {
    const labels: Label[] = shown.map((p) => ({
      at: pinAt(profile, p.elevationM, frame),
      width: Math.max(textWidth(p.value, 17) + 4, textWidth(p.note, 11) + 2),
    }));
    return { shown, labels, placed: placeLabels(labels, line) };
  };
  let drawn = layOut(pins ?? []);
  // no room for all of them: the lift is the one the page can do without
  if (!allClear(drawn.labels, drawn.placed))
    drawn = layOut(drawn.shown.filter((p) => p.key !== "lift"));
  const { shown, labels, placed } = drawn;
  const height = Math.ceil(
    Math.max(frame.bottom + 12, ...placed.map((l) => l.top + LABEL_HEIGHT + 6)),
  );
  return (
    <svg
      data-elevation-profile={profile.shape}
      viewBox={`0 0 ${WIDTH} ${height}`}
      // one pixel over the white below: between them a seam of sky showed
      // the light end of the sky starts here, below the white text over it
      className="-mb-px block w-full bg-linear-to-b from-[#2a63a5] to-[#7fb0dd] to-75%"
      role="img"
      aria-label={[
        t.elevationProfile,
        ...shown.map((p) => `${p.value}, ${p.note}`),
      ].join(". ")}
    >
      {ridgeLines(profile, frame).map((ridge, i) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: the API's fixed two ridges
          key={i}
          d={d(ridge, height)}
          fill="#fff"
          opacity={i === 0 ? 0.42 : 0.22}
        />
      ))}
      <path d={d(line, height)} fill="var(--card)" />
      {freezingY != null && (
        <line
          data-freezing-line
          x1={0}
          x2={WIDTH}
          y1={freezingY}
          y2={freezingY}
          stroke="#be185d"
          strokeWidth={2}
          strokeDasharray="6 4"
        />
      )}
      {shown.map((p, i) => {
        const { x, y } = labels[i].at;
        const l = placed[i];
        const right = l.anchor === "start";
        return (
          <g key={p.key} data-slope-pin={p.key}>
            <line
              x1={x}
              x2={x}
              y1={y}
              y2={l.top + LABEL_HEIGHT - 4}
              stroke={COLOUR[p.kind]}
              strokeWidth={1.5}
              strokeDasharray={p.heightUnknown ? "3 3" : undefined}
            />
            <circle
              cx={x}
              cy={y}
              r={5}
              fill={COLOUR[p.kind]}
              stroke="#fff"
              strokeWidth={2}
            />
            {freezingY != null &&
              freezingY >= l.top &&
              freezingY <= l.top + LABEL_HEIGHT && (
                <rect
                  x={l.left}
                  y={l.top}
                  width={labels[i].width}
                  height={LABEL_HEIGHT}
                  fill="var(--card)"
                />
              )}
            <text
              x={right ? l.left : l.left + labels[i].width}
              y={l.top + 15}
              textAnchor={right ? "start" : "end"}
              fontSize={17}
              fontWeight={700}
              fill={COLOUR[p.kind]}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {p.value}
            </text>
            <text
              x={right ? l.left : l.left + labels[i].width}
              y={l.top + 29}
              textAnchor={right ? "start" : "end"}
              fontSize={11}
              fill="var(--color-mute)"
            >
              {p.note}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
