import type { CSSProperties, ReactElement } from "react";
import type { CardFacts, Fact } from "@/lib/share/facts";

/**
 * The share card's drawing, for next/og: flexbox and inline styles only. Plain functions, not
 * components, so that the finished tree holds every word (png-text.ts reads them there).
 * The colours are the table's own (globals.css, `.table-glass` and the picked resort's label).
 */

export const FORMATS = {
  /** a feed post, 4:5 */
  feed: { width: 1080, height: 1350 },
  /** a story or a reel's cover, 9:16 */
  story: { width: 1080, height: 1920 },
} as const;
export type Format = keyof typeof FORMATS;
export const isFormat = (x: string): x is Format => Object.hasOwn(FORMATS, x);

export const APP_URL = "jp-ski-map.vercel.app";
/** Both sources ask for their words wherever a picture made from them goes (DATA-LICENSES.md). */
const CREDITS = [
  "Runs and lifts © OpenStreetMap contributors, OpenSkiMap. Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and",
  "© Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.",
];

const ROOM = "#07090d";
const PLATE = "#0b1018";
const EDGE = "#7fefff66";
const HAIRLINE = "#7fefff33";
const CYAN = "#7fefff";
const TEXT = "#eafcff";
const MUTE = "#a9bdd0";
const AMBER = "#ffd9a6";
const MARGIN = 56;

const column: CSSProperties = { display: "flex", flexDirection: "column" };
const row: CSSProperties = { display: "flex" };

/** The picked resort's label on the table: amber, with a drawing frame's four corners. */
function nameplate({ title, subtitle, date }: CardFacts) {
  const corner = (at: CSSProperties, sides: CSSProperties) => (
    <div
      style={{
        position: "absolute",
        width: 26,
        height: 26,
        borderStyle: "solid",
        borderColor: "#ffffff",
        borderWidth: 0,
        ...at,
        ...sides,
      }}
    />
  );
  return (
    <div style={{ ...column, alignItems: "flex-start" }}>
      <div style={{ ...row, position: "relative", padding: 14 }}>
        {corner({ top: 0, left: 0 }, { borderTopWidth: 3, borderLeftWidth: 3 })}
        {corner(
          { top: 0, right: 0 },
          { borderTopWidth: 3, borderRightWidth: 3 },
        )}
        {corner(
          { bottom: 0, left: 0 },
          { borderBottomWidth: 3, borderLeftWidth: 3 },
        )}
        {corner(
          { bottom: 0, right: 0 },
          { borderBottomWidth: 3, borderRightWidth: 3 },
        )}
        <div
          style={{
            ...row,
            background: AMBER,
            color: "#14181f",
            borderRadius: 6,
            padding: "8px 28px 12px",
            fontSize: 84,
            fontWeight: 700,
            letterSpacing: -2,
            lineHeight: 1.1,
          }}
        >
          {title}
        </div>
      </div>
      <div
        style={{
          ...row,
          marginTop: 12,
          marginLeft: 14,
          background: "#050c16d9",
          color: TEXT,
          borderRadius: 6,
          padding: "10px 18px",
          fontSize: 28,
        }}
      >
        <div style={{ ...row }}>{subtitle}</div>
        <div style={{ ...row, color: CYAN, marginLeft: 18 }}>{date}</div>
      </div>
    </div>
  );
}

function number(fact: Fact, size: number, colour: string) {
  return (
    <div style={{ ...row, alignItems: "flex-end" }}>
      <div
        style={{
          ...row,
          fontSize: size,
          fontWeight: 700,
          lineHeight: 0.95,
          letterSpacing: size * -0.03,
          color: fact.value === "—" ? MUTE : colour,
        }}
      >
        {fact.value}
      </div>
      {fact.unit && (
        <div
          style={{
            ...row,
            fontSize: size * 0.34,
            fontWeight: 600,
            color: MUTE,
            marginLeft: size * 0.08,
            marginBottom: size * 0.06,
          }}
        >
          {fact.unit}
        </div>
      )}
    </div>
  );
}

const label = (fact: Fact, size: number) => (
  <div style={{ ...row, fontSize: size, fontWeight: 600, color: TEXT }}>
    {fact.label}
  </div>
);

const source = (fact: Fact) => (
  <div style={{ ...column, fontSize: 20, color: MUTE, lineHeight: 1.35 }}>
    {fact.where && (
      <div style={{ ...row, color: AMBER, fontSize: 25, fontWeight: 600 }}>
        {fact.where}
      </div>
    )}
    <div style={{ ...row }}>{fact.source}</div>
  </div>
);

/** The numbers, on a solid plate: never on the picture itself. */
function plate({ newSnow, depth, lifts }: CardFacts) {
  const side = (fact: Fact) => (
    <div style={{ ...column }}>
      {label(fact, 25)}
      <div style={{ ...row, margin: "8px 0 6px" }}>
        {number(fact, 74, TEXT)}
      </div>
      {source(fact)}
    </div>
  );
  return (
    <div
      style={{
        ...column,
        background: PLATE,
        border: `2px solid ${EDGE}`,
        borderRadius: 14,
        boxShadow: "0 0 44px #29e6ff40",
      }}
    >
      <div style={{ ...row }}>
        <div
          style={{
            ...column,
            width: 470,
            padding: "30px 32px 28px",
            justifyContent: "space-between",
          }}
        >
          {label(newSnow, 32)}
          {number(newSnow, newSnow.value.length > 2 ? 168 : 212, CYAN)}
          {source(newSnow)}
        </div>
        <div
          style={{
            ...column,
            flex: 1,
            borderLeft: `2px solid ${HAIRLINE}`,
          }}
        >
          <div style={{ ...column, padding: "26px 28px 20px" }}>
            {side(depth)}
          </div>
          <div
            style={{
              ...column,
              padding: "20px 28px 26px",
              borderTop: `2px solid ${HAIRLINE}`,
            }}
          >
            {side(lifts)}
          </div>
        </div>
      </div>
      <div
        style={{
          ...row,
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: `2px solid ${HAIRLINE}`,
          padding: "16px 32px 18px",
          fontSize: 25,
        }}
      >
        <div style={{ ...row, color: MUTE }}>As reported by the resorts</div>
        <div style={{ ...row, color: CYAN, fontWeight: 600 }}>{APP_URL}</div>
      </div>
    </div>
  );
}

const credits = (
  <div
    style={{
      ...column,
      marginTop: 14,
      fontSize: 14,
      lineHeight: 1.35,
      color: "#c3d0dd",
    }}
  >
    {CREDITS.map((line) => (
      <div key={line} style={{ ...row }}>
        {line}
      </div>
    ))}
  </div>
);

/** A shade from the room's dark into the picture, so that words over it can be read. */
const shade = (style: CSSProperties, to: "top" | "bottom", dark: string) => (
  <div
    style={{
      position: "absolute",
      left: 0,
      right: 0,
      backgroundImage: `linear-gradient(to ${to}, ${ROOM}00, ${dark})`,
      ...style,
    }}
  />
);

/** The ruler round the table's glass, as decoration. */
const rim = (at: CSSProperties) => (
  <div
    style={{
      ...row,
      position: "absolute",
      left: MARGIN,
      right: MARGIN,
      height: 22,
      borderTop: `2px solid ${EDGE}`,
      justifyContent: "space-between",
      ...at,
    }}
  >
    {Array.from({ length: 61 }, (_, i) => (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: identical marks in a fixed row
        key={i}
        style={{ width: 2, height: i % 5 ? 9 : 18, background: HAIRLINE }}
      />
    ))}
  </div>
);

export function shareCard(
  facts: CardFacts,
  format: Format,
  terrain: string,
): ReactElement {
  const { width, height } = FORMATS[format];
  const story = format === "story";
  // Instagram lays its own buttons over a story's first 250 px and last 340
  const [top, bottom] = story ? [262, 344] : [44, 28];
  // a story is taller than the picture: the table's dark frame is over and under it
  const art = story
    ? { left: -81, top: 96, width: 1242, height: 1552 }
    : { left: 0, top: 0, width: 1080, height: 1350 };
  return (
    <div
      style={{
        ...row,
        position: "relative",
        width,
        height,
        background: ROOM,
        fontFamily: "Inter",
        color: TEXT,
      }}
    >
      {/* biome-ignore lint/performance/noImgElement: next/og draws an <img>, not a page */}
      <img
        alt=""
        src={terrain}
        width={art.width}
        height={art.height}
        style={{ position: "absolute", left: art.left, top: art.top }}
      />
      {shade({ top: art.top, height: 300 }, "top", story ? ROOM : `${ROOM}b3`)}
      {shade(
        { top: art.top + art.height - 520, height: 520 },
        "bottom",
        story ? ROOM : `${ROOM}e6`,
      )}
      {story && rim({ top: 64 })}
      {story && rim({ bottom: 96 })}
      <div
        style={{
          ...column,
          position: "absolute",
          top,
          bottom,
          left: MARGIN,
          right: MARGIN,
          justifyContent: "space-between",
        }}
      >
        {nameplate(facts)}
        <div style={{ ...column }}>
          {plate(facts)}
          {credits}
        </div>
      </div>
    </div>
  );
}
