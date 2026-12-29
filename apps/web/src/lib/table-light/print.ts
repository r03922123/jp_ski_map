import type { Sun } from "@/lib/table-light/now";

/**
 * What is printed on the table and hangs over it (SPEC-hakuba-table T8): the survey's name
 * and scale, the compass's letters, and the sun's way. Places are in the block's units.
 */

const SPAN_M = [25_480, 33_240] as const;
/** The model is 1.5 times as tall as the valley: what is round has to be drawn flatter. */
const TALLER = 1.5;
export const COMPASS_RADIUS_M = 15_500;
export const COMPASS_Z = 4_700;
const ORBIT_M = 19_500;
/** Of the survey's colours, from the violet foot to the yellow top. */
const SURVEY_M = [500, 3_000] as const;

/** Where a place of the sun is on the dome over the table. */
export function onOrbit({
  azimuthDeg,
  altitudeDeg,
}: Sun): [number, number, number] {
  const [az, alt] = [azimuthDeg, altitudeDeg].map((d) => (d * Math.PI) / 180);
  const flat = ORBIT_M * Math.cos(alt);
  return [
    0.5 + (flat * Math.sin(az)) / SPAN_M[0],
    0.5 - (flat * Math.cos(az)) / SPAN_M[1],
    (ORBIT_M * Math.sin(alt)) / TALLER,
  ];
}

const PER_HOUR = 6;
/** The sun's way from hour to hour while it is up, smooth through the hours the API gives. */
export function orbitSpots(
  hours: Sun[],
): { hour: number; at: [number, number, number] }[] {
  const spots: { hour: number; at: [number, number, number] }[] = [];
  // counted on, so that north is no jump
  const az = hours.map((h) => h.azimuthDeg);
  for (let i = 1; i < az.length; i++)
    az[i] = az[i - 1] + ((((az[i] - az[i - 1]) % 360) + 540) % 360) - 180;
  const smooth = (of: number[], i: number, f: number) => {
    const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map(
      (k) => of[Math.min(of.length - 1, Math.max(0, k))],
    );
    return (
      b +
      0.5 *
        f *
        (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    );
  };
  const alt = hours.map((h) => h.altitudeDeg);
  // the first hour as `sunNow` has it, so that the sun is on its way in it too
  const first = ([a, b, c]: number[], x: number) =>
    (a * (x - 1) * (x - 2)) / 2 - b * x * (x - 2) + (c * x * (x - 1)) / 2;
  // each hour's place is its middle's: the first begins half an hour before it
  const from = hours.length < 3 ? 0 : -PER_HOUR / 2;
  for (let step = from; step <= (hours.length - 1) * PER_HOUR; step++) {
    const x = step / PER_HOUR;
    const i = Math.floor(x);
    const at = (of: number[]) =>
      x < 1 && hours.length >= 3 ? first(of, x) : smooth(of, i, x - i);
    const altitudeDeg = at(alt);
    if (altitudeDeg > 0)
      spots.push({ hour: x, at: onOrbit({ azimuthDeg: at(az), altitudeDeg }) });
  }
  return spots;
}

const [SHEET_W, SHEET_H, ROW] = [1024, 512, 64];
/** The widest name that fits the edge. */
const NAME_LONG = 33;
const linesOf = (name: string, real: (m: number) => number) => [
  [`TERRAIN SURVEY   ${name}`, name].find((l) => l.length <= NAME_LONG) ??
    "TERRAIN SURVEY",
  "COPERNICUS DEM 30 M   HEIGHT x1.5",
  "N",
  "E",
  "S",
  "W",
  `${Math.round(real(SURVEY_M[1]))} M`,
  `${Math.round(real(SURVEY_M[0]))} M`,
];
const LETTERS_FROM = 2;
/** The bearings the compass says in figures, in the two rows of S and W. */
const BEARINGS = [30, 60, 120, 150, 210, 240, 300, 330] as const;
const bearingAt = (i: number) => [
  200 + (i % 4) * 120,
  ROW * (LETTERS_FROM + 2 + Math.floor(i / 4)),
];

/** The print as a picture; null where a page may not draw one. */
export function drawPrint(
  name: string,
  /** the height above the sea that a height of the model stands for */
  real: (m: number) => number,
): HTMLCanvasElement | null {
  const sheet = document.createElement("canvas");
  sheet.width = SHEET_W;
  sheet.height = SHEET_H;
  const g = sheet.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#000";
  g.fillRect(0, 0, SHEET_W, SHEET_H);
  g.fillStyle = "#fff";
  g.textBaseline = "middle";
  g.font = "600 40px ui-monospace, Menlo, Consolas, monospace";
  linesOf(name.toUpperCase(), real).forEach((line, i) => {
    g.fillText(line, 8, ROW * (i + 0.5));
  });
  BEARINGS.forEach((deg, i) => {
    const [x, y] = bearingAt(i);
    g.fillText(String(deg).padStart(3, "0"), x + 4, y + ROW / 2);
  });
  // the hatching at the end of a letter's row
  for (let x = 0; x < 240; x += 16) {
    g.beginPath();
    g.moveTo(768 + x, ROW * 3 - 12);
    g.lineTo(776 + x, ROW * 3 - 12);
    g.lineTo(788 + x, ROW * 2 + 12);
    g.lineTo(780 + x, ROW * 2 + 12);
    g.fill();
  }
  g.fillRect(768, ROW * 3 + 8, 240, ROW - 16);
  return sheet;
}

type Print = {
  at: number[];
  within: number[];
  stand: number[];
  color: number[];
};
type Rgba = readonly [number, number, number, number];
const CYAN: Rgba = [0.16, 0.9, 1, 0.8];
const ICE: Rgba = [0.62, 0.93, 1, 0.85];
const WHITE: Rgba = [0.92, 1, 1, 1];
const FAINT: Rgba = [0.16, 0.9, 1, 0.55];

/** Every piece of print as triangles. */
export function printed(): Print {
  const print: Print = { at: [], within: [], stand: [], color: [] };
  /** Corners from the top left round to the bottom left. */
  const piece = (
    at: number[][],
    stand: number[][],
    [x, y, w, h]: number[],
    color: Rgba | Rgba[],
  ) => {
    const within = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      print.at.push(...at[i]);
      print.stand.push(...stand[i]);
      print.within.push(within[i][0] / SHEET_W, within[i][1] / SHEET_H);
      const own = Array.isArray(color[0])
        ? (color as Rgba[])[i]
        : (color as Rgba);
      print.color.push(...own);
    }
  };
  const lying = Array.from({ length: 4 }, () => [0, 0]);
  const HATCH = [768, ROW * 2, 240, ROW];
  const SOLID = [780, ROW * 3 + 20, 200, 20];
  // along the east edge, read from the east, and along the south one, read from the south
  const edges: ((along: number, out: number) => number[])[] = [
    (along, out) => [1 + out / SPAN_M[0], 1 - along / SPAN_M[1], 6],
    (along, out) => [along / SPAN_M[0], 1 + out / SPAN_M[1], 6],
  ];
  // a phone looks north and its screen begins further along that edge
  for (const [k, edge] of edges.entries()) {
    const start = k === 0 ? 1_200 : 6_000;
    const flat = (
      from: number,
      out: number,
      long: number,
      tall: number,
      box: number[],
      color: Rgba,
    ) =>
      piece(
        [
          edge(from, out),
          edge(from + long, out),
          edge(from + long, out + tall),
          edge(from, out + tall),
        ],
        lying,
        box,
        color,
      );
    flat(start, 260, 2_600, 300, HATCH, CYAN);
    flat(start, 580, 7_600, 610, [0, 0, 800, ROW], ICE);
    flat(start, 1_090, 7_600, 610, [0, ROW, 800, ROW], ICE);
  }

  // the compass's letters, north the brightest, and its bearings in between
  const onRing = (
    deg: number,
    wide: number,
    tall: number,
    box: number[],
    color: Rgba,
  ) => {
    const a = (deg * Math.PI) / 180;
    const far = COMPASS_RADIUS_M * 1.06;
    const at = [
      0.5 + (Math.sin(a) * far) / SPAN_M[0],
      0.5 - (Math.cos(a) * far) / SPAN_M[1],
      COMPASS_Z,
    ];
    piece(
      [at, at, at, at],
      [
        [-wide, tall],
        [wide, tall],
        [wide, -tall],
        [-wide, -tall],
      ],
      box,
      color,
    );
  };
  for (let i = 0; i < 4; i++) {
    const size = i === 0 ? 1.35 : 1;
    onRing(
      i * 90,
      380 * size,
      480 * size,
      [0, ROW * (LETTERS_FROM + i), 40, ROW],
      i === 0 ? WHITE : CYAN,
    );
  }
  BEARINGS.forEach((deg, i) => {
    onRing(deg, 480, 330, [...bearingAt(i), 80, ROW], FAINT);
  });

  // the survey's scale: a post beside the block, as tall as the heights it stands for
  const post = [1.045, -0.03];
  const steps: [number, Rgba][] = [
    [500, [0.3, 0.13, 0.85, 1]],
    [1_000, [0.1, 0.36, 1, 1]],
    [1_625, [0.08, 0.88, 0.66, 1]],
    [2_200, [0.45, 0.95, 0.2, 1]],
    [3_000, [1, 0.92, 0.12, 1]],
  ];
  for (let i = 0; i + 1 < steps.length; i++) {
    const [[low, dark], [high, bright]] = [steps[i], steps[i + 1]];
    const [a, b] = [
      [...post, high],
      [...post, low],
    ];
    piece(
      [a, a, b, b],
      [
        [-190, 0],
        [190, 0],
        [190, 0],
        [-190, 0],
      ],
      SOLID,
      [bright, bright, dark, dark],
    );
  }
  for (const [row, z] of [
    [6, SURVEY_M[1]],
    [7, SURVEY_M[0]],
  ]) {
    const at = [...post, z];
    piece(
      [at, at, at, at],
      [
        [330, 330],
        [2_330, 330],
        [2_330, -330],
        [330, -330],
      ],
      [0, ROW * row, 200, ROW],
      CYAN,
    );
  }
  return print;
}
