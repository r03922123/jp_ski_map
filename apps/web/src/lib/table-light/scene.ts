import { type Heights, invert } from "@/lib/table-light/heights";
import type { KeyLight, Sun, Wind } from "@/lib/table-light/now";
import { type Fence, fenceOf } from "@/lib/table-light/pace";
import {
  COMPASS_RADIUS_M,
  COMPASS_Z,
  onOrbit,
  orbitSpots,
  printed,
} from "@/lib/table-light/print";
import {
  BEAM,
  COLUMN,
  CURTAIN,
  DEPTH,
  GLASS,
  HAZE,
  MIRROR,
  MODEL,
  MOTES,
  ORBIT,
  PRINT,
  RING,
  ROOM,
  SHADOW,
  SUN,
  WIND,
} from "@/lib/table-light/shaders";
import { STEP_S, type Streamline } from "@/lib/table-light/wind";

/** A resort as light: where its base stands, and what falls and blows over it. */
type Beacon = {
  u: number;
  v: number;
  elevationM: number;
  /** 0 to 1; 1 is the picked one */
  power: number;
  /** 0 to 1 of falling snow or rain; 0 without a number */
  falling: number;
  rain?: boolean;
  /** its reported depth, cm: a column beside the beam; null for none */
  depthCm?: number | null;
  /** the report is old: a dimmed column */
  old?: boolean;
  wind?: Wind | null;
};
export type Wave = { u: number; v: number; bornS: number };
export type Frame = {
  /** the block's units to the screen */
  matrix: ArrayLike<number>;
  timeS: number;
  /** metres up to which the model has been built; over 3300 is all of it */
  revealM: number;
  bearingDeg: number;
  /** 0 with the valley in view, 1 close up on a resort */
  close: number;
  /** how much of the side light and its shade: less under a projection, none under its sun */
  side: number;
  /** the share of the sky under cloud, 0 to 1 */
  sky: number;
  /** one picture for reduced motion: whole paths, no running lights */
  still: boolean;
  /** the survey's front over the ground, 0 to 1 and past it, and its strength */
  survey: readonly [front: number, strength: number];
  /** where the sun is, for its place on its way; null if nobody says or it is down */
  sun: Sun | null;
  lamp: { u: number; v: number; power: number };
  waves: Wave[];
};

const WAVE_M_PER_S = 5200;
const WAVE_LIFE_S = 4.2;
const HAZE_SHEETS = 9;
const BLOCK_CM = 10; // of snow to a block of a column
const FRAME_U = 0.133; // the frame's lit rim, in the block's units (its margin over its span)
const FRAME_V = 0.1;

type Program = {
  gl: WebGLProgram;
  at: Record<string, WebGLUniformLocation | null>;
};
type Mesh = { vao: WebGLVertexArrayObject; count: number };

/** Where the block is on the screen: the middle over its ridge, and half its size. */
function onScreen(m: ArrayLike<number>): [number, number, number, number] {
  const middle = (m[3] + m[7]) / 2 + m[11] * 2500 + m[15];
  const spots = [
    [0, 0, 2500],
    [1, 0, 2500],
    [0, 1, 2500],
    [1, 1, 2500],
  ].map(([u, v, z]) => {
    const [x, y, w] = [0, 1, 3].map(
      (r) => m[r] * u + m[4 + r] * v + m[8 + r] * z + m[12 + r],
    );
    const far = Math.max(w, middle * 0.3); // a corner beside or behind the camera
    return [x / far, y / far];
  });
  const [xs, ys] = [spots.map((s) => s[0]), spots.map((s) => s[1])];
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  return [
    (left + right) / 2,
    high - (high - low) * 0.12,
    Math.max(0.3, (right - left) / 2),
    Math.max(0.3, (high - low) * 0.8),
  ];
}

/** The same numbers each time, so that the table looks the same each time. */
export const seeded = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 16_807) % 2_147_483_647;
    return s / 2_147_483_647;
  };
};

export type TableScene = {
  draw(frame: Frame): void;
  fence: Fence;
  clear(): void;
  setBeacons(beacons: Beacon[]): void;
  setWind(lines: Streamline[]): void;
  /** the sun's places hour by hour, for its way over the table */
  setOrbit(hours: Sun[]): void;
  /** the sun has moved on, and the ridges' shadows with it */
  setKey(light: KeyLight): void;
  /** no haze, shafts or mirror: for a device that is getting slow */
  setPlain(plain: boolean): void;
  resize(width: number, height: number, ratio: number): void;
  dispose(): void;
};

export function createScene(
  canvas: HTMLCanvasElement,
  heights: Heights,
  light: KeyLight,
  phone: boolean,
  /** what is printed on and over the table (print.ts); null where a page may not draw it */
  sheet: HTMLCanvasElement | null,
): TableScene | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    depth: true,
    stencil: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  const program = ([vertex, fragment]: readonly [string, string]): Program => {
    const p = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (
        !gl.getShaderParameter(shader, gl.COMPILE_STATUS) &&
        !gl.isContextLost()
      )
        throw new Error(`table light: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
    }
    ["a_at", "a_in", "a_beam", "a_mote", "a_kind"].forEach((name, i) => {
      gl.bindAttribLocation(p, i, name);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`table light: ${gl.getProgramInfoLog(p)}`);
    const at: Program["at"] = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0; i < n; i++) {
      const name = (gl.getActiveUniform(p, i)?.name ?? "").replace("[0]", "");
      at[name] = gl.getUniformLocation(p, name);
    }
    return { gl: p, at };
  };

  const programs = {
    depth: program(DEPTH),
    model: program(MODEL),
    mirror: program(MIRROR),
    glass: program(GLASS),
    curtain: program(CURTAIN),
    haze: program(HAZE),
    beam: program(BEAM),
    motes: program(MOTES),
    room: program(ROOM),
    wind: program(WIND),
    shadow: program(SHADOW),
    print: program(PRINT),
    ring: program(RING),
    orbit: program(ORBIT),
    sun: program(SUN),
    column: program(COLUMN),
  };

  const select = (p: Program) => {
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's name, not a hook
    gl.useProgram(p.gl);
  };
  const mesh = (
    parts: { slot: number; size: number; data: Float32Array }[],
    index?: Uint32Array,
  ): Mesh & { buffers: WebGLBuffer[] } => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = parts.map(({ slot, size, data }) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 0, 0);
      return buffer;
    });
    if (index) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      buffers.push(buffer);
    }
    gl.bindVertexArray(null);
    return {
      vao,
      count: index ? index.length : parts[0].data.length / parts[0].size,
      buffers,
    };
  };

  // the model: a grid over the block, and round it the cut wall down to the glass
  const [nx, ny] = phone ? [168, 220] : [256, 336];
  const at: number[] = [];
  const index: number[] = [];
  for (let y = 0; y <= ny; y++)
    for (let x = 0; x <= nx; x++) at.push(x / nx, y / ny, 1);
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const a = y * (nx + 1) + x;
      index.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
    }
  const wall = (n: number, place: (t: number) => [number, number]) => {
    for (let i = 0; i <= n; i++) {
      const base = at.length / 3;
      const [u, v] = place(i / n);
      at.push(u, v, 1, u, v, 0);
      if (i < n)
        index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  };
  const walls = index.length;
  wall(nx, (t) => [t, 0]);
  wall(nx, (t) => [t, 1]);
  wall(ny, (t) => [0, t]);
  wall(ny, (t) => [1, t]);
  const model = mesh(
    [{ slot: 0, size: 3, data: new Float32Array(at) }],
    new Uint32Array(index),
  );

  /** Quads as two triangles each: corners in turn, with their place in the quad. */
  const quads = (list: { corners: number[][]; within: number[][] }[]) => {
    const order = [0, 1, 2, 0, 2, 3];
    return mesh([
      {
        slot: 0,
        size: 3,
        data: new Float32Array(
          list.flatMap((q) => order.flatMap((i) => q.corners[i])),
        ),
      },
      {
        slot: 1,
        size: 2,
        data: new Float32Array(
          list.flatMap((q) => order.flatMap((i) => q.within[i])),
        ),
      },
    ]);
  };
  const [l, t, r, b] = [-FRAME_U, -FRAME_V, 1 + FRAME_U, 1 + FRAME_V];
  const glass = quads([
    {
      corners: [
        [l, t, 0],
        [r, t, 0],
        [r, b, 0],
        [l, b, 0],
      ],
      within: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    },
  ]);
  const screen = mesh([
    {
      slot: 0,
      size: 3,
      data: new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
    },
  ]);
  const curtain = (() => {
    // round corners, as the frame has
    const c = 0.05;
    const points: [number, number][] = [];
    for (const [cx, cy, from] of [
      [r - c, t + c, -90],
      [r - c, b - c, 0],
      [l + c, b - c, 90],
      [l + c, t + c, 180],
    ])
      for (let i = 0; i <= 8; i++) {
        const a = ((from + (i * 90) / 8) * Math.PI) / 180;
        points.push([cx + Math.cos(a) * c, cy + Math.sin(a) * c]);
      }
    points.push(points[0]);
    const lengths = points.map((p, i) =>
      i === 0
        ? 0
        : Math.hypot(
            (p[0] - points[i - 1][0]) * 25_480,
            (p[1] - points[i - 1][1]) * 33_240,
          ),
    );
    const total = lengths.reduce((a, b) => a + b, 0);
    let run = 0;
    return quads(
      points.slice(1).map((p, i) => {
        const q = points[i];
        const [from, to] = [run / total, (run + lengths[i + 1]) / total];
        run += lengths[i + 1];
        return {
          corners: [
            [...q, 0],
            [...p, 0],
            [...p, 3400],
            [...q, 3400],
          ],
          within: [
            [from, 0],
            [to, 0],
            [to, 1],
            [from, 1],
          ],
        };
      }),
    );
  })();
  const haze = quads(
    Array.from({ length: HAZE_SHEETS }, (_, i) => {
      const z = 640 + i * 62;
      const k = i / (HAZE_SHEETS - 1);
      return {
        corners: [
          [0, 0, z],
          [1, 0, z],
          [1, 1, z],
          [0, 1, z],
        ],
        within: [
          [k, 0],
          [k, 0],
          [k, 1],
          [k, 1],
        ],
      };
    }),
  );
  const dust = (() => {
    const next = seeded(7);
    const n = phone ? 420 : 1000;
    const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++)
      data.set(
        [next() * 1.2 - 0.1, next() * 1.16 - 0.08, next(), next()],
        i * 4,
      );
    return mesh([
      { slot: 3, size: 4, data },
      { slot: 4, size: 2, data: new Float32Array(n * 2) },
    ]);
  })();
  const ring = quads(
    Array.from({ length: 144 }, (_, i) => {
      const spot = (k: number, across: number) => {
        const a = (k / 144) * 2 * Math.PI;
        const far = COMPASS_RADIUS_M * (0.93 + 0.07 * across);
        return [
          0.5 + (Math.sin(a) * far) / 25_480,
          0.5 - (Math.cos(a) * far) / 33_240,
          COMPASS_Z,
        ];
      };
      return {
        corners: [spot(i, 0), spot(i + 1, 0), spot(i + 1, 1), spot(i, 1)],
        within: [
          [i / 144, 0],
          [(i + 1) / 144, 0],
          [(i + 1) / 144, 1],
          [i / 144, 1],
        ],
      };
    }),
  );
  const print = (() => {
    const p = printed();
    return mesh([
      { slot: 0, size: 3, data: new Float32Array(p.at) },
      { slot: 1, size: 2, data: new Float32Array(p.within) },
      { slot: 4, size: 2, data: new Float32Array(p.stand) },
      { slot: 2, size: 4, data: new Float32Array(p.color) },
    ]);
  })();
  const spot = mesh([{ slot: 0, size: 3, data: new Float32Array(3) }]);
  let orbit: ReturnType<typeof mesh> | null = null;
  let columns: ReturnType<typeof mesh> | null = null;
  let beams: ReturnType<typeof mesh> | null = null;
  let snow: ReturnType<typeof mesh> | null = null;
  let wind: ReturnType<typeof mesh> | null = null;

  const texture = (unit: number, upload: () => void) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    upload();
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    return tex;
  };
  const { width, height } = heights;
  // half floats: whole floats are not smoothed between pixels everywhere
  const textures = [
    texture(0, () =>
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R16F,
        width,
        height,
        0,
        gl.RED,
        gl.FLOAT,
        heights.m,
      ),
    ),
    texture(1, () =>
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        width,
        height,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        null,
      ),
    ),
  ];

  if (sheet)
    textures.push(
      texture(2, () =>
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          sheet,
        ),
      ),
    );

  /** A ribbon along each of the air's paths. */
  const ribbons = (lines: Streamline[]) => {
    const next = seeded(41);
    const [spots, within, way]: number[][] = [[], [], []];
    for (const { points, speedMs } of lines) {
      const seed = next();
      const whole = (points.length - 1) * STEP_S;
      const push = (i: number, side: number) => {
        const [u, v] = points[i];
        // the last spot has no next one: it goes on as the way there went
        const [a, b] =
          i + 1 < points.length
            ? points[i + 1]
            : [2 * u - points[i - 1][0], 2 * v - points[i - 1][1]];
        spots.push(u, v, i * STEP_S);
        within.push(side, seed);
        way.push(a, b, whole, speedMs);
      };
      for (let i = 0; i + 1 < points.length; i++)
        for (const [k, side] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ])
          push(i + k, side);
    }
    return spots.length
      ? mesh([
          { slot: 0, size: 3, data: new Float32Array(spots) },
          { slot: 1, size: 2, data: new Float32Array(within) },
          { slot: 2, size: 4, data: new Float32Array(way) },
        ])
      : null;
  };

  const shadows = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadows);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    textures[1],
    0,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let shadowsDue = true;
  /** Once for each place of the sun, not for each frame. */
  const cast = () => {
    shadowsDue = false;
    const { east, north, rise } = light.ground;
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadows);
    // it is drawn into, so it can't be read from
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    select(programs.shadow);
    gl.uniform1i(programs.shadow.at.u_heights, 0);
    gl.uniform3f(programs.shadow.at.u_ground, east, -north, rise);
    gl.bindVertexArray(screen.vao);
    gl.drawArrays(gl.TRIANGLES, 0, screen.count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, textures[1]);
  };

  const spots = new Float32Array(32);
  let spotted = 0;
  let plain = false;
  let ratio = 1;
  const unit = (v: readonly number[]) => v.map((k) => k / Math.hypot(...v));
  let key = unit(light.key);

  function draw(f: Frame) {
    if (!gl || gl.isContextLost()) return;
    const inverse = invert(f.matrix);
    if (!inverse) return;
    if (shadowsDue) cast();
    // where every ray meets: the camera
    const eye = [8, 9, 10].map((i) => inverse[i] / inverse[11]);
    const pass = (
      p: Program,
      m: Mesh | null,
      mode: number = gl.TRIANGLES,
      from = 0,
    ) => {
      if (!m) return;
      select(p);
      gl.bindVertexArray(m.vao);
      gl.uniformMatrix4fv(p.at.u_matrix, false, new Float32Array(f.matrix));
      gl.uniform1f(p.at.u_time, f.timeS);
      gl.uniform1f(p.at.u_reveal, f.revealM);
      gl.uniform1i(p.at.u_heights, 0);
      gl.uniform1i(p.at.u_shadow, 1);
      gl.uniform1i(p.at.u_print, 2);
      gl.uniform1f(p.at.u_close, f.close);
      gl.uniform1f(p.at.u_sky, f.sky);
      gl.uniform4f(
        p.at.u_lamp,
        f.lamp.u,
        f.lamp.v,
        2600 - 1500 * f.close,
        f.lamp.power,
      );
      if (m === model)
        gl.drawElements(mode, m.count - from, gl.UNSIGNED_INT, from * 4);
      else gl.drawArrays(mode, 0, m.count);
    };

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0xff);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    // what the mountains hide
    gl.colorMask(false, false, false, false);
    select(programs.depth);
    gl.uniform1f(programs.depth.at.u_mirror, 1);
    pass(programs.depth, model);

    if (!plain) {
      // the reflection: only where the glass shows
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.ALWAYS, 1, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      gl.depthMask(false);
      pass(programs.glass, glass);
      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.EQUAL, 1, 0xff);
      // each spot of glass once, by the nearest face of the mirrored model
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.disable(gl.DEPTH_TEST);
      select(programs.mirror);
      gl.uniform1f(programs.mirror.at.u_mirror, -1);
      // the cut faces the viewer, so it comes before the slopes behind it
      pass(programs.mirror, model, gl.TRIANGLES, walls);
      pass(programs.mirror, model);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.STENCIL_TEST);
    }

    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const m = programs.model;
    select(m);
    gl.uniform1f(m.at.u_mirror, 1);
    gl.uniform3f(m.at.u_eye, eye[0], eye[1], eye[2]);
    gl.uniform3f(m.at.u_key, key[0], key[1], key[2]);
    gl.uniform3f(m.at.u_tint, ...light.tint);
    gl.uniform1f(m.at.u_night, light.night);
    gl.uniform1f(m.at.u_side, f.side);
    const bearing = (f.bearingDeg * Math.PI) / 180;
    // the way the viewer looks over the ground, east and south
    gl.uniform2f(m.at.u_look, Math.sin(bearing), -Math.cos(bearing));
    gl.uniform2f(m.at.u_survey, f.survey[0], f.survey[1]);
    gl.uniform2fv(m.at.u_spots, spots);
    gl.uniform1f(m.at.u_spotted, spotted);
    const waves = new Float32Array(16);
    f.waves.slice(-4).forEach((w, i) => {
      const age = f.timeS - w.bornS;
      const left = 1 - age / WAVE_LIFE_S;
      waves.set(
        [
          w.u,
          w.v,
          age * WAVE_M_PER_S * (1 - 0.72 * f.close),
          left > 0 ? left ** 1.6 : 0,
        ],
        i * 4,
      );
    });
    gl.uniform4fv(m.at.u_waves, waves);
    pass(m, model);

    const room = (front: number) => {
      select(programs.room);
      gl.uniform4f(programs.room.at.u_table, ...onScreen(f.matrix));
      gl.uniform1f(programs.room.at.u_front, front);
      gl.uniform3f(programs.room.at.u_tint, ...light.tint);
      gl.uniform1f(programs.room.at.u_night, light.night);
      pass(programs.room, screen);
    };
    if (f.close < 1) room(plain ? -1 : 0);
    if (!plain) {
      pass(programs.haze, haze);
      if (f.close < 1) {
        gl.disable(gl.DEPTH_TEST);
        room(1);
        gl.enable(gl.DEPTH_TEST);
      }
    }
    pass(programs.curtain, curtain);
    for (const p of [programs.beam, programs.column, programs.print]) {
      select(p);
      gl.uniform2f(p.at.u_right, Math.cos(bearing), Math.sin(bearing));
    }
    pass(programs.beam, beams);
    pass(programs.column, columns);
    // under a projection the survey's scale could pass for the projection's
    if (sheet && f.side >= 0.9) pass(programs.print, print);
    if (f.close < 0.4) {
      pass(programs.ring, ring);
      select(programs.orbit);
      gl.uniform2f(programs.orbit.at.u_view, canvas.width, canvas.height);
      gl.uniform1f(programs.orbit.at.u_size, ratio);
      pass(programs.orbit, orbit);
      if (f.sun && orbit) {
        const at = programs.sun.at;
        select(programs.sun);
        gl.uniform3f(at.u_place, ...onOrbit(f.sun));
        gl.uniform3f(at.u_tint, ...light.tint);
        gl.uniform1f(at.u_size, ratio);
        pass(programs.sun, spot, gl.POINTS);
      }
    }

    select(programs.motes);
    gl.uniform1f(programs.motes.at.u_size, ratio);
    gl.uniform1f(programs.motes.at.u_snow, 0);
    pass(programs.motes, dust, gl.POINTS);
    if (snow) {
      gl.uniform1f(programs.motes.at.u_snow, 1);
      pass(programs.motes, snow, gl.POINTS);
    }
    select(programs.wind);
    gl.uniform2f(programs.wind.at.u_view, canvas.width, canvas.height);
    gl.uniform1f(programs.wind.at.u_size, ratio);
    gl.uniform1f(programs.wind.at.u_still, f.still ? 1 : 0);
    pass(programs.wind, wind);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  const drop = (m: ReturnType<typeof mesh> | null) => {
    if (!m) return;
    for (const buffer of m.buffers) gl.deleteBuffer(buffer);
    gl.deleteVertexArray(m.vao);
  };

  return {
    draw,
    fence: fenceOf(gl),
    clear() {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    setBeacons(beacons) {
      drop(beams);
      drop(snow);
      drop(columns);
      spotted = Math.min(16, beacons.length);
      beacons.slice(0, 16).forEach((b, i) => {
        // the runs climb to the west of the base
        spots.set([b.u - 0.05, b.v], i * 2);
      });
      const lit = beacons.filter((b) => b.power > 0);
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ];
      beams = lit.length
        ? mesh([
            {
              slot: 2,
              size: 4,
              data: new Float32Array(
                lit.flatMap((b) =>
                  corners.flatMap(() => [b.u, b.v, b.elevationM, b.power]),
                ),
              ),
            },
            {
              slot: 1,
              size: 2,
              data: new Float32Array(lit.flatMap(() => corners.flat())),
            },
          ])
        : null;
      const deep = beacons.filter((b) => b.depthCm);
      columns = deep.length
        ? mesh([
            {
              slot: 2,
              size: 4,
              data: new Float32Array(
                deep.flatMap((b) =>
                  corners.flatMap(() => [
                    b.u,
                    b.v,
                    b.elevationM,
                    (b.depthCm ?? 0) / BLOCK_CM,
                  ]),
                ),
              ),
            },
            {
              slot: 1,
              size: 2,
              data: new Float32Array(deep.flatMap(() => corners.flat())),
            },
            {
              slot: 4,
              size: 2,
              data: new Float32Array(
                deep.flatMap((b) =>
                  corners.flatMap(() => [b.old ? 0.45 : 1, b.u]),
                ),
              ),
            },
          ])
        : null;
      const next = seeded(23);
      const flakes: number[] = [];
      const kinds: number[] = [];
      const carried: number[] = [];
      for (const b of beacons)
        for (let i = 0; i < b.falling * (phone ? 90 : 170); i++) {
          const [a, far] = [next() * 2 * Math.PI, Math.sqrt(next()) * 2100];
          flakes.push(
            b.u + (Math.cos(a) * far) / 25_480,
            b.v + (Math.sin(a) * far) / 33_240,
            next(),
            next(),
          );
          kinds.push(0.55 + 0.45 * b.falling, b.elevationM);
          // rain is too quick to be carried as far
          const drift = (b.wind?.speedMs ?? 0) * (b.rain ? 40 : 220);
          carried.push(
            (b.wind?.east ?? 0) * drift,
            -(b.wind?.north ?? 0) * drift,
            b.rain ? 1 : 0,
          );
        }
      snow = flakes.length
        ? mesh([
            { slot: 3, size: 4, data: new Float32Array(flakes) },
            { slot: 4, size: 2, data: new Float32Array(kinds) },
            { slot: 0, size: 3, data: new Float32Array(carried) },
          ])
        : null;
    },
    setWind(lines) {
      drop(wind);
      wind = ribbons(lines);
    },
    setOrbit(hours) {
      drop(orbit);
      const spots = orbitSpots(hours);
      const [at, side, on]: number[][] = [[], [], []];
      for (let i = 0; i + 1 < spots.length; i++) {
        // a night between two days is no way of the sun
        if (spots[i + 1].hour - spots[i].hour > 0.5) continue;
        const push = (k: number, edge: number) => {
          const here = spots[i + k];
          // both ends run the same way, so that the line has no notches
          const [a, b] = [spots[i].at, spots[i + 1].at];
          at.push(...here.at);
          side.push(edge, here.hour);
          on.push(...here.at.map((x, j) => x + b[j] - a[j]), 0);
        };
        for (const [k, edge] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ])
          push(k, edge);
      }
      orbit = at.length
        ? mesh([
            { slot: 0, size: 3, data: new Float32Array(at) },
            { slot: 4, size: 2, data: new Float32Array(side) },
            { slot: 2, size: 4, data: new Float32Array(on) },
          ])
        : null;
    },
    setKey(next) {
      light = next;
      key = unit(next.key);
      shadowsDue = true;
    },
    setPlain(next) {
      plain = next;
    },
    resize(w, h, next) {
      ratio = next;
      const [cw, ch] = [Math.round(w * next), Math.round(h * next)];
      if (canvas.width === cw && canvas.height === ch) return;
      canvas.width = cw;
      canvas.height = ch;
    },
    dispose() {
      for (const m of [
        model,
        glass,
        screen,
        curtain,
        haze,
        dust,
        beams,
        snow,
        wind,
        ring,
        print,
        spot,
        orbit,
        columns,
      ])
        drop(m);
      for (const t of textures) gl.deleteTexture(t);
      gl.deleteFramebuffer(shadows);
      for (const p of Object.values(programs)) gl.deleteProgram(p.gl);
    },
  };
}
