/**
 * The table's light. Every position is in the block's own units: u from the west edge, v from
 * the north edge (0 to 1), and metres up. Colours come out premultiplied: with no alpha they
 * add light to the map under the canvas, with alpha they shade it.
 */
const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform mat4 u_matrix;
uniform float u_time;
uniform float u_reveal;
const vec2 SPAN = vec2(25480.0, 33240.0);
const vec3 AMBER = vec3(1.0, 0.70, 0.36);
const vec3 IVORY = vec3(1.0, 0.92, 0.78);
const vec3 ICE = vec3(0.62, 0.76, 1.0);
const vec3 CYAN = vec3(0.16, 0.90, 1.0);
const vec3 LIME = vec3(0.97, 0.90, 0.16);
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 1.7) * 0.15;
}
`;

const MODEL_VERTEX = `${HEAD}
uniform sampler2D u_heights;
uniform float u_mirror;
in vec3 a_at;
out vec3 v_at;
out float v_wall;
invariant gl_Position;
void main() {
  float h = texture(u_heights, a_at.xy).r * a_at.z;
  v_at = vec3(a_at.xy, h);
  v_wall = 1.0 - a_at.z;
  // the map's cut leans out by a pixel of its heights towards the foot
  vec2 foot = (a_at.xy - 0.5) * 1.007 + 0.5;
  gl_Position = u_matrix * vec4(mix(a_at.xy, foot, v_wall), h * u_mirror, 1.0);
}`;

/** Depth only: what the mountains hide. */
export const DEPTH = [
  MODEL_VERTEX,
  `${HEAD}
out vec4 o;
void main() { o = vec4(0.0); }`,
] as const;

export const MODEL = [
  MODEL_VERTEX,
  `${HEAD}
uniform sampler2D u_heights;
uniform sampler2D u_shadow;
uniform vec3 u_eye;
uniform vec3 u_key;
uniform vec3 u_tint;
uniform float u_night;
uniform float u_sky;
uniform vec4 u_lamp;
uniform vec4 u_waves[4];
uniform float u_close;
uniform float u_side;
in vec3 v_at;
in float v_wall;
out vec4 o;

uniform vec2 u_look;
uniform vec2 u_spots[16]; // the resorts
uniform float u_spotted;
uniform vec2 u_survey; // how far the survey's front has come (0 to 1), and how strong it is

/** A height as the survey's colour: violet, blue, green, yellow from 500 to 3000 m. */
vec3 survey(float h) {
  float t = clamp((h - 500.0) / 2500.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.30, 0.13, 0.85), vec3(0.10, 0.36, 1.0), smoothstep(0.0, 0.2, t));
  c = mix(c, vec3(0.08, 0.88, 0.66), smoothstep(0.2, 0.45, t));
  c = mix(c, vec3(0.45, 0.95, 0.20), smoothstep(0.45, 0.68, t));
  return mix(c, vec3(1.0, 0.92, 0.12), smoothstep(0.68, 0.95, t));
}
/** The projector's lines over the ground, as far apart on the screen near as far. */
float weave(float d) {
  float fine = log2(max(fwidth(d), 1.0) * 3.2);
  float every = exp2(floor(fine));
  float a = 0.5 + 0.5 * cos(d / every * 6.2832);
  float b = 0.5 + 0.5 * cos(d / every * 3.1416);
  return mix(a, b, fract(fine));
}

float contour(float h, float every, float width) {
  float at = h / every;
  float d = abs(fract(at - 0.5) - 0.5) / max(fwidth(at), 1e-4);
  return 1.0 - smoothstep(width, width + 1.0, d);
}

void main() {
  vec2 uv = v_at.xy;
  float h = v_at.z;
  vec2 ground = uv * SPAN;
  vec3 toEye = normalize((u_eye - v_at) * vec3(SPAN.x, SPAN.y, 1.5));
  vec3 light = vec3(0.0);
  float shade = 0.0;

  if (v_wall > 0.001) {
    // the cut: glowing strata, brightest under the crest, as if lit through the glass
    float strata = contour(h, 200.0, 0.3);
    float drift = 0.75 + 0.25 * noise(vec2(ground.x + ground.y, h * 3.0) / 1500.0 + u_time * 0.05);
    float top = texture(u_heights, uv).r;
    float glow = exp(-(top - h) / 260.0);
    light += CYAN * vec3(0.7, 1.0, 0.9) * (strata * 0.17 * drift + glow * 0.22);
    light += CYAN * exp(-h / 120.0) * 0.22;
  } else {
    vec2 px = 1.0 / vec2(textureSize(u_heights, 0));
    float e = texture(u_heights, uv + vec2(px.x, 0)).r - texture(u_heights, uv - vec2(px.x, 0)).r;
    float s = texture(u_heights, uv + vec2(0, px.y)).r - texture(u_heights, uv - vec2(0, px.y)).r;
    vec2 cell = 2.0 * px * SPAN;
    vec3 n = normalize(vec3(-e * 1.5 / cell.x, -s * 1.5 / cell.y, 1.0));
    float lit = texture(u_shadow, uv).r;
    float facing = max(dot(n, u_key), 0.0);
    float snow = smoothstep(900.0, 1900.0, h);

    // a low warm key from the side, and what it does not reach in cold shade
    // under cloud both are softer: the light comes from the whole sky
    float key = lit * smoothstep(0.12, 0.85, facing) * u_side * (1.0 - 0.5 * u_sky);
    // the redder the sun, the more the snow glows against the shade: alpenglow
    float low = 1.0 - u_tint.b;
    light += u_tint * key * (1.0 + 1.1 * low * low) * (0.10 + 0.26 * snow) * mix(1.0, 0.6, u_close);
    // close up the runs and their names lie on it, and must stay easy to read; at the
    // outline the map's own mountain is a little larger, and a shade beyond it would show
    float outline = smoothstep(0.02, 0.3, dot(n, toEye));
    shade = (1.0 - lit * smoothstep(0.0, 0.4, facing)) * mix(0.42, 0.16, u_close) * outline * u_side * (1.0 - 0.4 * u_sky);
    // by night the whole ground is dark, and what light there is lies on the snow
    shade = max(shade, u_night * mix(0.5, 0.3, u_close) * outline);
    light += ICE * vec3(0.10, 0.16, 0.34) * shade * 0.55;

    // the hologram: the forest green under the snow line, woven of the projector's lines, and
    // the survey that runs over it (the film table the owner asked for; the heights are real)
    // close up the runs come forward, and under a projection its colours do
    float whole = (1.0 - u_close) * mix(0.3, 1.0, step(0.9, u_side));
    // and round the resorts, where the map has its runs
    float near = 1e6;
    for (int i = 0; i < int(u_spotted); i++) near = min(near, length((uv - u_spots[i]) * SPAN));
    whole *= mix(0.42, 1.0, smoothstep(1500.0, 3600.0, near));
    if (whole > 0.0) {
      float lines = weave(dot(ground, u_look));
      // in the sun's own colour, and at night only the glow of the thing itself
      vec3 body = vec3(0.2 + 0.3 * max(n.z - 0.6, 0.0)) * (1.0 - 0.45 * u_night)
        + 1.1 * key * (1.0 + 1.1 * low * low) * u_tint;
      vec3 wood = mix(vec3(0.03, 0.34, 0.17), vec3(0.10, 0.52, 0.30), noise(ground / 420.0));
      vec3 self = mix(wood, vec3(0.70, 0.90, 1.12) * (0.9 + 0.5 * key * (1.0 - u_night)), snow) * body;
      float at = dot(uv - 0.5, u_look * SPAN / length(u_look * SPAN)) / 1.42 + 0.5;
      float past = u_survey.x - at;
      float seen = smoothstep(0.0, 0.01, past) * (1.0 - smoothstep(0.30, 0.62, past)) * u_survey.y;
      // the bands of the survey drift with the height, so that the slopes read as slopes
      float bands = 0.8 + 0.2 * sin(h / 19.0 + noise(ground / 900.0) * 5.0);
      self = mix(self, survey(h) * (0.34 + 0.6 * body) * bands, seen * 0.88);
      self += mix(CYAN, LIME, 0.25) * exp(-pow(past / 0.006, 2.0)) * u_survey.y * 0.9;
      self *= 0.62 + 0.5 * lines;
      self += CYAN * contour(h, 200.0, 0.2) * 0.10;
      light = mix(light, self * 0.95, whole);
      shade = mix(shade, 0.66, whole * outline);
    }

    // ridges against the dark: light from behind
    float rim = pow(1.0 - max(dot(n, toEye), 0.0), 4.0);
    light += mix(CYAN, ICE, snow * 0.6) * rim * 0.34;

    // snow: a broad sheen, and single crystals that flash as the view or the hour moves
    vec3 half_ = normalize(u_key + toEye);
    light += u_tint * pow(max(dot(n, half_), 0.0), 26.0) * snow * lit * mix(0.42, 0.2, u_close) * u_side * (1.0 - 0.6 * u_sky);
    vec2 grain = ground / mix(95.0, 24.0, u_close);
    float crystal = hash(floor(grain));
    float flash = pow(0.5 + 0.5 * sin(crystal * 91.0 + u_time * (0.5 + crystal) + dot(toEye.xy, vec2(41.0, 57.0))), 24.0);
    float dot_ = 1.0 - smoothstep(0.08, 0.34, length(fract(grain) - 0.5));
    light += vec3(1.0, 0.97, 0.92) * step(0.93, crystal) * flash * dot_ * snow * (0.3 + 0.7 * lit) * 0.95
      * step(0.9, u_side); // under a projection it could pass for data

    // the lamp under the finger: warm light, and the finer contours it brings out
    float away = length((uv - u_lamp.xy) * SPAN);
    float lamp = exp(-pow(away / u_lamp.z, 2.0)) * u_lamp.w;
    light += AMBER * lamp * mix(1.0, 0.55, u_close) * (0.12 + 0.5 * max(n.z - 0.35, 0.0) * (0.35 + facing));
    light += IVORY * contour(h, mix(50.0, 20.0, u_close), 0.15) * lamp * mix(0.62, 0.26, u_close);

    // a tap's wave, running out over the ground
    for (int i = 0; i < 4; i++) {
      vec4 w = u_waves[i];
      float d = length((uv - w.xy) * SPAN);
      float front = d - w.z;
      float band = exp(-pow(front / (260.0 + w.z * 0.02), 2.0));
      float wake = exp(front / (900.0 + w.z * 0.12)) * step(front, 0.0);
      light += (IVORY * band * 0.5 + AMBER * wake * (0.10 + 0.55 * contour(h, 100.0, 0.2))) * w.w;
    }
  }

  // the entry: a sheet of light builds the model from the glass up; above it only its lines
  float over = h - u_reveal;
  if (over > 0.0 && u_reveal < 3300.0) {
    float mesh = max(contour(ground.x, 700.0, 0.1), contour(ground.y, 700.0, 0.1));
    float fade = exp(-over / 1300.0);
    // the map stands there already: it dissolves into its lines rather than going out
    float begun = smoothstep(0.0, 260.0, u_reveal);
    light = CYAN * (mesh * 0.42 + contour(h, 100.0, 0.15) * 0.3) * fade * begun;
    shade = 0.93 * begun;
  }
  light += IVORY * exp(-pow(over / 34.0, 2.0)) * step(u_reveal, 3300.0) * 0.9;
  o = vec4(light, shade);
}`,
] as const;

/** The model again, upside down in the glass it stands on. */
export const MIRROR = [
  MODEL_VERTEX,
  `${HEAD}
uniform sampler2D u_heights;
in vec3 v_at;
in float v_wall;
out vec4 o;
void main() {
  float fall = exp(-v_at.z / 620.0);
  float top = texture(u_heights, v_at.xy).r;
  float crest = exp(-abs(top - v_at.z) / 55.0) * v_wall;
  float strata = smoothstep(0.86, 1.0, abs(fract(v_at.z / 200.0) - 0.5) * 2.0);
  vec3 light = CYAN * vec3(0.5, 0.95, 0.8) * fall * (0.13 + 0.12 * strata) + IVORY * crest * exp(-v_at.z / 1500.0) * 0.42;
  o = vec4(light * step(v_at.z, u_reveal), 0.0);
}`,
] as const;

/** Flat pieces: a corner of each and where it lies in the piece (0 to 1). */
const PIECE_VERTEX = `${HEAD}
in vec3 a_at;
in vec2 a_in;
out vec3 v_at;
out vec2 v_in;
void main() {
  v_at = a_at;
  v_in = a_in;
  gl_Position = u_matrix * vec4(a_at, 1.0);
}`;

/** Only marks where the glass is, for the reflection. */
export const GLASS = [
  PIECE_VERTEX,
  `${HEAD}
out vec4 o;
void main() { o = vec4(0.0); }`,
] as const;

/** The projector's curtain from the frame up, with a light running round it. */
export const CURTAIN = [
  PIECE_VERTEX,
  `${HEAD}
in vec2 v_in;
out vec4 o;
void main() {
  float up = v_in.y;
  float rays = 0.45 + 0.55 * cloud(vec2(v_in.x * 160.0, u_time * 0.12));
  float veil = pow(1.0 - up, 3.2) * rays * 0.13;
  float foot = exp(-up * 46.0) * 0.5;
  // the projectors in the rim: a lens each, and its beam opening as it rises
  float lens = abs(fract(v_in.x * 44.0) - 0.5);
  float beam = exp(-pow(lens / (0.05 + up * 0.62), 2.0)) * pow(1.0 - up, 3.0) * 0.17
    + exp(-pow(lens / 0.075, 2.0)) * exp(-up * 90.0) * 1.5;
  float run = 0.0;
  for (int i = 0; i < 2; i++) {
    float behind = fract(u_time * 0.028 + float(i) * 0.5 - v_in.x);
    // a soft head, so that the light is not cut off in front
    run += exp(-behind * 26.0) * smoothstep(0.0, 0.02, behind);
  }
  veil += run * (exp(-up * 30.0) * 0.95 + pow(1.0 - up, 5.0) * 0.16);
  float on = smoothstep(0.0, 700.0, u_reveal);
  o = vec4(mix(CYAN, IVORY, clamp(run, 0.0, 1.0) * 0.5) * (veil + beam + foot * 0.4) * on, 0.0);
}`,
] as const;

/**
 * The room: cold light behind the ridge, and the projector's shafts through the dusty air. The
 * back light is hidden by the mountains; the shafts pass before them.
 */
export const ROOM = [
  `${HEAD}
in vec3 a_at;
out vec2 v_screen;
void main() {
  v_screen = a_at.xy;
  gl_Position = vec4(a_at.xy, 0.99999, 1.0);
}`,
  `${HEAD}
uniform vec4 u_table;
uniform float u_front;
uniform float u_close;
uniform vec3 u_tint;
uniform float u_night;
uniform float u_sky;
in vec2 v_screen;
out vec4 o;
void main() {
  vec2 p = (v_screen - u_table.xy) / u_table.zw;
  float grain = (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 160.0;
  vec3 light = vec3(0.0);
  if (u_front < 0.5) {
    float behind = exp(-dot(p * vec2(0.85, 1.5), p * vec2(0.85, 1.5)));
    float air = 0.7 + 0.5 * cloud(p * 1.6 + vec2(u_time * 0.02, -u_time * 0.012));
    // the sky behind the ridge takes the sun's colour while the sun is low
    vec3 dusk = mix(vec3(0.20, 0.29, 0.52), u_tint * vec3(0.5, 0.42, 0.62), clamp(1.15 - u_tint.b * 1.7, 0.0, 0.8) * (1.0 - u_night));
    light += dusk * behind * air * mix(0.52, 0.34, u_night);
    // a clear night has its stars; they are the room's, not a chart of the sky
    vec2 cell = gl_FragCoord.xy / 5.0;
    float star = hash(floor(cell));
    float shine = pow(max(0.0, 1.0 - length(fract(cell) - 0.5) * 2.6), 2.0);
    light += vec3(0.8, 0.88, 1.0) * step(0.9955, star) * shine * u_night * (1.0 - u_sky) * smoothstep(-0.2, 0.7, p.y)
      * (0.45 + 0.55 * sin(u_time * (0.4 + star * 1.7) + star * 900.0));
    light += CYAN * vec3(0.35, 0.8, 0.9) * (1.0 - 0.6 * u_night) * exp(-dot(p * vec2(1.3, 3.4), p * vec2(1.3, 3.4))) * 0.13;
  }
  // shafts from a lamp above the table, off to one side
  vec2 from = p - vec2(-0.75, 3.1);
  float angle = from.x / -from.y;
  // -1: a slow device gets only the back light
  if (u_front >= 0.0) {
  float rays = cloud(vec2(angle * 15.0 + 3.0, u_time * 0.035)) * 0.65
    + noise(vec2(angle * 46.0, u_time * 0.06)) * 0.35;
  float cone = exp(-pow((angle - 0.24) * 2.7, 2.0));
  float fall = smoothstep(-0.7, 0.5, p.y) * smoothstep(3.2, 0.9, p.y);
  light += mix(CYAN, IVORY, 0.6) * smoothstep(0.40, 0.85, rays) * cone * fall
    * mix(0.15, 0.06, u_front) * (1.0 - 0.7 * u_night);
  }
  float on = smoothstep(200.0, 2600.0, u_reveal) * (1.0 - min(1.0, u_close * 1.8));
  o = vec4(max(light * on + grain * step(0.001, on) * 0.5, 0.0), 0.0);
}`,
] as const;

/** Haze in the valley: sheets a little apart, thinned where the ground comes through. */
export const HAZE = [
  PIECE_VERTEX,
  `${HEAD}
uniform sampler2D u_heights;
uniform vec4 u_lamp;
uniform float u_close;
uniform float u_sky;
in vec3 v_at;
in vec2 v_in;
out vec4 o;
void main() {
  vec2 uv = v_at.xy;
  float clear = v_at.z - texture(u_heights, uv).r;
  if (clear < 0.0) discard;
  vec2 p = uv * SPAN / 3600.0;
  float body = cloud(p + vec2(u_time * 0.016, u_time * 0.009) + v_in.x * 0.35);
  float edge = smoothstep(0.0, 0.05, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  float thick = smoothstep(0.36, 0.78, body - v_in.x * 0.16) * smoothstep(0.0, 170.0, clear) * edge;
  float lamp = exp(-pow(length((uv - u_lamp.xy) * SPAN) / (u_lamp.z * 1.3), 2.0)) * u_lamp.w;
  float a = thick * 0.062 * (1.0 + 1.8 * u_sky) * (1.0 - 0.92 * u_close) * smoothstep(1500.0, 3200.0, u_reveal);
  o = vec4((mix(vec3(0.50, 0.60, 0.80), AMBER, 0.24) + AMBER * lamp * 2.4) * a, a * 0.5);
}`,
] as const;

/** A resort's column of light, turned to the viewer. */
export const BEAM = [
  `${HEAD}
uniform vec2 u_right;
in vec4 a_beam;
in vec2 a_in;
out vec2 v_in;
out float v_power;
void main() {
  v_in = a_in;
  v_power = a_beam.w;
  float tall = mix(900.0, 1700.0, step(0.9, a_beam.w));
  vec2 side = u_right * (a_in.x - 0.5) * mix(620.0, 900.0, step(0.9, a_beam.w)) / SPAN;
  gl_Position = u_matrix * vec4(a_beam.xy + side, a_beam.z + a_in.y * tall, 1.0);
}`,
  `${HEAD}
uniform float u_close;
in vec2 v_in;
in float v_power;
out vec4 o;
void main() {
  float across = abs(v_in.x - 0.5) * 2.0;
  float core = exp(-pow(across * 9.0, 2.0)) * 0.8 + exp(-pow(across * 3.0, 2.0)) * 0.36;
  float rise = 0.8 + 0.2 * sin(v_in.y * 26.0 - u_time * 2.4);
  float a = core * pow(1.0 - v_in.y, 1.7) * rise * v_power * mix(1.0, 0.34, u_close);
  o = vec4(mix(CYAN, IVORY, core) * a * smoothstep(2400.0, 3300.0, u_reveal), 0.0);
}`,
] as const;

/**
 * Motes over the table, and snow over a resort. Dust rises, glows and is amber: it is the
 * projector's, not weather. Snow and rain fall only where the API has them.
 */
export const MOTES = [
  `${HEAD}
uniform float u_size;
uniform float u_snow;
in vec4 a_mote;
in vec2 a_kind;
in vec3 a_at; // the wind: metres it carries one flake, east and south; 1 in z for rain
out float v_glow;
out float v_soft;
void main() {
  float seed = a_mote.w;
  vec3 at = a_mote.xyz;
  if (u_snow > 0.5) {
    float rain = a_at.z;
    float fall = fract(at.z - u_time * (0.045 + 0.03 * seed) * mix(1.0, 9.0, rain));
    at.xy += vec2(sin(u_time * 0.7 + seed * 40.0), cos(u_time * 0.5 + seed * 31.0)) * 90.0 * (1.0 - rain) / SPAN;
    at.xy += a_at.xy * (0.5 - fall) / SPAN;
    at.z = a_kind.y + fall * 1500.0;
    v_glow = smoothstep(0.0, 0.12, fall) * smoothstep(1.0, 0.7, fall) * a_kind.x;
  } else {
    float life = fract(at.z + u_time * (0.007 + 0.012 * seed));
    at.xy += vec2(noise(vec2(seed * 90.0, u_time * 0.09)), noise(vec2(u_time * 0.08, seed * 70.0))) * 0.05 - 0.025;
    float gather = smoothstep(3300.0, 0.0, u_reveal);
    at.xy = mix(at.xy, vec2(0.5) + (at.xy - 0.5) * 1.7, gather);
    at.z = life * 5200.0 * (1.0 + gather);
    v_glow = smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.45, life)
      * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(u_time * (0.6 + seed) + seed * 50.0), 3.0)) * (1.0 + gather);
  }
  gl_Position = u_matrix * vec4(at, 1.0);
  float big = step(0.955, seed) * (1.0 - u_snow);
  v_soft = big;
  v_glow *= mix(1.0, 0.20, big);
  gl_PointSize = u_size * mix(1.4 + 2.2 * fract(seed * 17.0), 15.0, big);
}`,
  `${HEAD}
uniform float u_snow;
in float v_glow;
in float v_soft;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // the few near ones are out of focus: even discs, as a lens draws them
  float dot_ = mix(exp(-d * d * 4.5), smoothstep(1.0, 0.82, d) * (0.55 + 0.45 * d), v_soft);
  vec3 c = mix(mix(AMBER, IVORY, 0.35), vec3(0.93, 0.97, 1.0), u_snow);
  o = vec4(c * dot_ * v_glow, 0.0);
}`,
] as const;

/**
 * The ridges' shadows for one place of the sun, into a texture: from each spot a walk towards
 * the light, and how far the highest ridge on the way stands over the ray. A wide lamp, so the
 * edge of a shadow softens with its distance from the ridge.
 */
export const SHADOW = [
  `${HEAD}
in vec3 a_at;
out vec2 v_uv;
void main() {
  v_uv = a_at.xy * 0.5 + 0.5;
  gl_Position = vec4(a_at.xy, 0.0, 1.0);
}`,
  `${HEAD}
uniform sampler2D u_heights;
uniform vec3 u_ground; // the way to the light, east and south, and its rise over a metre
in vec2 v_uv;
out vec4 o;
void main() {
  float from = texture(u_heights, v_uv).r;
  float open = 1.0;
  float far = 90.0;
  for (int i = 0; i < 90; i++) {
    vec2 at = v_uv + u_ground.xy * far / SPAN;
    if (min(at.x, at.y) < 0.0 || max(at.x, at.y) > 1.0) break;
    float over = texture(u_heights, at).r - from - far * u_ground.z;
    open = min(open, 1.0 - over / far * 9.0);
    if (open <= 0.0) break;
    far += 45.0 + far * 0.035;
  }
  o = vec4(clamp(open, 0.0, 1.0));
}`,
] as const;

/**
 * The wind of this hour: light running along the air's own paths (wind.ts), close over the
 * ground. a_at: a spot of the path and when the air is there, s; a_in: which edge of the
 * ribbon, and the path's seed; a_beam: the next spot, how long the path takes, and its m/s.
 */
export const WIND = [
  `${HEAD}
uniform sampler2D u_heights;
uniform vec2 u_view;
uniform float u_size;
uniform float u_still;
in vec3 a_at;
in vec2 a_in;
in vec4 a_beam;
out float v_across;
out float v_glow;
out float v_head;
vec4 over(vec2 at) {
  float h = textureLod(u_heights, at, 0.0).r + 160.0 + 480.0 * hash(vec2(a_in.y, 4.4));
  return u_matrix * vec4(at, h, 1.0);
}
void main() {
  vec4 here = over(a_at.xy);
  vec4 next = over(a_beam.xy);
  // as wide on the screen near and far, or the far ones would be lost
  vec2 run = (next.xy / max(next.w, 1e-4) - here.xy / max(here.w, 1e-4)) * u_view;
  vec2 side = normalize(vec2(-run.y, run.x) + 1e-5);
  float strong = clamp(a_beam.w / 12.0, 0.0, 1.0);
  gl_Position = here;
  gl_Position.xy += side * (a_in.x - 0.5) * mix(3.0, 5.0, strong) * u_size * 2.0 / u_view * here.w;
  float whole = a_beam.z;
  float round_ = whole + 2.5 + 3.0 * a_in.y;
  float head = fract(u_time / round_ + a_in.y * 7.0) * round_;
  float age = head - a_at.z;
  float comet = smoothstep(-0.25, 0.0, age) * exp(-max(age, 0.0) * 1.25);
  v_head = smoothstep(-0.25, 0.0, age) * exp(-max(age, 0.0) * 7.0);
  float ends = smoothstep(0.0, 1.0, a_at.z) * smoothstep(0.0, 1.0, whole - a_at.z);
  // the whole path stands faintly, so that the shape of the flow shows
  v_glow = ends * mix(0.42, 1.0, strong) * mix(0.09 + comet, 0.5, u_still);
  v_across = a_in.x;
}`,
  `${HEAD}
uniform float u_close;
in float v_across;
in float v_glow;
in float v_head;
out vec4 o;
void main() {
  float d = abs(v_across - 0.5) * 2.0;
  float a = (exp(-d * d * 5.0)) * v_glow * smoothstep(2600.0, 3300.0, u_reveal);
  o = vec4(mix(ICE * vec3(0.8, 0.95, 1.0), vec3(1.0), v_head) * a * mix(1.0, 0.7, u_close), 0.0);
}`,
] as const;

/** The table's own print: flat on the glass, or standing (a_kind, m) and turned to the viewer. */
export const PRINT = [
  `${HEAD}
uniform vec2 u_right;
in vec3 a_at;
in vec2 a_in;
in vec2 a_kind;
in vec4 a_beam;
out vec2 v_in;
out vec4 v_color;
void main() {
  v_in = a_in;
  v_color = a_beam;
  gl_Position = u_matrix * vec4(a_at.xy + u_right * a_kind.x / SPAN, a_at.z + a_kind.y, 1.0);
}`,
  `${HEAD}
uniform sampler2D u_print;
uniform float u_close;
in vec2 v_in;
in vec4 v_color;
out vec4 o;
void main() {
  float ink = texture(u_print, v_in).r;
  float on = smoothstep(2200.0, 3300.0, u_reveal) * (1.0 - u_close);
  o = vec4(v_color.rgb * ink * v_color.a * on, 0.0);
}`,
] as const;

/**
 * The compass over the table. a_in: the bearing (0 to 1, clockwise from north) and the place
 * across the band.
 */
export const RING = [
  PIECE_VERTEX,
  `${HEAD}
uniform float u_close;
in vec2 v_in;
out vec4 o;
void main() {
  float d = v_in.y;
  float px = fwidth(d);
  float band = smoothstep(0.30 - px, 0.30 + px, d) * (1.0 - smoothstep(0.62 - px, 0.62 + px, d));
  float tens = v_in.x * 36.0;
  float tick = (1.0 - smoothstep(0.02, 0.045, abs(fract(tens + 0.5) - 0.5))) * step(d, 0.25);
  float hair = smoothstep(0.0, px, d - 0.94) * step(d, 0.99);
  float dash = step(0.5, fract(v_in.x * 180.0));
  float behind = fract(u_time * 0.045 - v_in.x);
  float run = exp(-behind * 9.0) * smoothstep(0.0, 0.03, behind);
  float a = band * (0.42 + 0.55 * run) + tick * 0.55 + hair * dash * 0.5;
  float on = smoothstep(1500.0, 3300.0, u_reveal) * (1.0 - min(1.0, u_close * 2.5));
  o = vec4(mix(CYAN, vec3(0.8, 1.0, 1.0), run * band * 0.5) * a * on * 0.85, 0.0);
}`,
] as const;

/**
 * The sun's way over the valley in the hours the API gives, as a line of light. a_at: a spot,
 * a_kind: the side of the line and the hour, a_beam: the next spot.
 */
export const ORBIT = [
  `${HEAD}
uniform vec2 u_view;
uniform float u_size;
in vec3 a_at;
in vec2 a_kind;
in vec4 a_beam;
out float v_hour;
out float v_across;
void main() {
  vec4 here = u_matrix * vec4(a_at, 1.0);
  vec4 next = u_matrix * vec4(a_beam.xyz, 1.0);
  vec2 run = (next.xy / max(next.w, 1e-4) - here.xy / max(here.w, 1e-4)) * u_view;
  vec2 side = normalize(vec2(-run.y, run.x) + 1e-5);
  gl_Position = here;
  gl_Position.xy += side * (a_kind.x - 0.5) * 7.0 * u_size * 2.0 / u_view * here.w;
  v_hour = a_kind.y;
  v_across = a_kind.x;
}`,
  `${HEAD}
uniform float u_close;
in float v_hour;
in float v_across;
out vec4 o;
void main() {
  float d = abs(v_across - 0.5) * 2.0;
  float line = exp(-d * d * 7.0);
  float hour = (1.0 - smoothstep(0.03, 0.06, abs(fract(v_hour + 0.5) - 0.5))) * (1.0 - smoothstep(0.9, 1.0, d));
  float on = smoothstep(1500.0, 3300.0, u_reveal) * (1.0 - min(1.0, u_close * 2.5));
  o = vec4(mix(AMBER, vec3(1.0, 0.6, 0.12), 0.6) * (line * 0.6 + hour * 0.8) * on, 0.0);
}`,
] as const;

/** Where the sun is on that way now. */
export const SUN = [
  `${HEAD}
uniform vec3 u_place;
uniform float u_size;
in vec3 a_at;
void main() {
  gl_Position = u_matrix * vec4(u_place, 1.0);
  gl_PointSize = 64.0 * u_size;
}`,
  `${HEAD}
uniform vec3 u_tint;
uniform float u_close;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.18, 0.24, d)) + exp(-d * d * 9.0) * 0.55 * (1.0 - smoothstep(0.6, 1.0, d));
  o = vec4(mix(u_tint, vec3(1.0), 0.35) * a * smoothstep(1500.0, 3300.0, u_reveal) * (1.0 - min(1.0, u_close * 2.5)), 0.0);
}`,
] as const;

/**
 * A resort's reported depth as a column of blocks, 10 cm each, with a dimmed one for an old
 * report. a_beam: its place and its depth in blocks; a_kind: how bright, and its seed.
 */
export const COLUMN = [
  `${HEAD}
uniform vec2 u_right;
in vec4 a_beam;
in vec2 a_in;
in vec2 a_kind;
out vec2 v_in;
out float v_blocks;
out vec2 v_kind;
void main() {
  v_in = a_in;
  v_blocks = a_beam.w;
  v_kind = a_kind;
  vec2 side = u_right * (a_in.x * 620.0 + 360.0) / SPAN;
  gl_Position = u_matrix * vec4(a_beam.xy + side, a_beam.z + a_in.y * a_beam.w * 230.0, 1.0);
}`,
  `${HEAD}
uniform float u_close;
in vec2 v_in;
in float v_blocks;
in vec2 v_kind;
out vec4 o;
void main() {
  float at = v_in.y * v_blocks;
  float built = smoothstep(2400.0, 3300.0, u_reveal) * v_blocks;
  float gap = step(0.18, fract(at)) * step(at, built);
  float edge = smoothstep(0.0, 0.08, v_in.x) * (1.0 - smoothstep(0.92, 1.0, v_in.x));
  float scan = 0.82 + 0.18 * sin(at * 9.0 - u_time * 3.0 + v_kind.y * 20.0);
  vec3 c = mix(CYAN * vec3(0.9, 0.85, 0.8), vec3(0.85, 1.0, 1.0), smoothstep(0.0, 12.0, at));
  float a = gap * edge * scan * v_kind.x * (1.0 - u_close);
  o = vec4(c * a * 0.78, a * 0.35);
}`,
] as const;
