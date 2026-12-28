import { memo } from "react";
import { pathOf, SHEET } from "./project";

/** Drawn here in code, from no picture: peaks, contour lines, trees, a frame and a compass. */

type Peak = [x: number, y: number, w: number, h: number];

// the high range west of the resorts, the lower hills east of them; far ones first
const WEST: Peak[] = [
  [92, 190, 92, 78],
  [58, 250, 84, 66],
  [112, 300, 88, 74],
  [70, 372, 104, 92],
  [122, 432, 78, 60],
  [62, 494, 92, 76],
  [116, 556, 90, 70],
  [68, 630, 100, 84],
  [110, 700, 76, 56],
];
const EAST: Peak[] = [
  [520, 330, 62, 34],
  [488, 420, 70, 38],
  [534, 470, 60, 34],
  [496, 560, 74, 42],
  [536, 630, 58, 32],
  [486, 700, 66, 36],
];

function PeakDrawing({ at: [x, y, w, h] }: { at: Peak }) {
  const left = x - w / 2;
  const right = x + w / 2;
  const top = y - h;
  // the shaded side: strokes from the ridge down, shorter towards the foot
  const hatch = [0.18, 0.34, 0.5, 0.66, 0.82]
    .map((t) => {
      const sx = x + (right - x) * t;
      const sy = top + h * t;
      return `M${sx} ${sy}l${-w * 0.07} ${h * 0.3 * (1 - t) + 5}`;
    })
    .join("");
  return (
    <>
      <path
        fill="#eddcb4"
        strokeWidth={1.8}
        d={`M${left} ${y}Q${x - w * 0.24} ${y - h * 0.42} ${x - w * 0.1} ${top + h * 0.2}L${x} ${top}L${x + w * 0.12} ${top + h * 0.26}Q${x + w * 0.27} ${y - h * 0.38} ${right} ${y}`}
      />
      <path
        strokeWidth={1.1}
        d={`${hatch}M${x} ${top}q${-w * 0.03} ${h * 0.2} ${w * 0.03} ${h * 0.34}t${-w * 0.04} ${h * 0.26}`}
      />
    </>
  );
}

const contour = (y: number, lift: number) =>
  pathOf(
    Array.from({ length: 41 }, (_, i) => {
      const x = 24 + i * 13.8;
      return {
        x,
        y:
          y +
          Math.sin(i / 3.1 + y) * lift +
          Math.sin(i / 1.7 + y * 2) * lift * 0.35,
      };
    }),
  );
const CONTOURS = Array.from({ length: 19 }, (_, i) =>
  contour(70 + i * 48, 9 + (i % 4) * 3),
).join("");

const TREES: [number, number][] = [
  [150, 238],
  [166, 246],
  [182, 520],
  [168, 530],
  [196, 612],
  [446, 640],
  [462, 632],
  [420, 760],
  [436, 768],
  [404, 772],
  [470, 262],
  [486, 270],
  [300, 860],
  [318, 868],
  [284, 872],
];

/** A star of four long points and four short, half of each inked. */
function Compass() {
  const star = (r: number, turn: number, waist: number) =>
    [0, 90, 180, 270].map((a) => (
      <g key={a} transform={`rotate(${a + turn})`}>
        <path d={`M0 ${-r}L${waist} ${-waist}L0 0Z`} fill="#4a3421" />
        <path d={`M0 ${-r}L${-waist} ${-waist}L0 0Z`} fill="#eddcb4" />
      </g>
    ));
  return (
    <g transform="translate(486 870)" strokeWidth={1.1}>
      <circle r={47} />
      <circle r={42} strokeDasharray="2 4.6" />
      {star(32, 45, 6)}
      {star(50, 0, 8)}
      <circle r={3.5} fill="#eddcb4" />
      <text
        y={-57}
        textAnchor="middle"
        fontSize={24}
        fill="#3b2a18"
        stroke="none"
        style={{ fontFamily: "var(--font-parchment-display)" }}
      >
        N
      </text>
    </g>
  );
}

export const Ornaments = memo(function Ornaments() {
  const { width, height } = SHEET;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      className="absolute inset-0 size-full"
      fill="none"
      stroke="#4a3421"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <filter id="parchment-hand" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.03"
          numOctaves={2}
          seed={7}
        />
        <feDisplacementMap in="SourceGraphic" scale={4} />
      </filter>
      <g filter="url(#parchment-hand)">
        <path d={CONTOURS} strokeWidth={0.8} opacity={0.22} />
        <g opacity={0.62}>
          {[...WEST, ...EAST].map((p) => (
            <PeakDrawing key={p.join()} at={p} />
          ))}
          {TREES.map(([x, y]) => (
            <path
              key={`${x},${y}`}
              strokeWidth={1.2}
              d={`M${x} ${y}v-5m-6 0h12l-6 -9zm2 -7h8l-4 -8z`}
            />
          ))}
        </g>
        <rect x={12} y={12} width={576} height={976} strokeWidth={2.4} />
        <rect x={20} y={20} width={560} height={960} strokeWidth={0.9} />
      </g>
      <Compass />
    </svg>
  );
});
