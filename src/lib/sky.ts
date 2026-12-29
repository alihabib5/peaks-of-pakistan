// The sky as a light source: a small HDR panorama made from the colours of the hour, with blurred copies for rough
// surfaces and for the light that reaches the ground from all sides. No picture is downloaded, and it follows the clock.
// The panorama is folded like an octahedron: the shader finds a direction in it without any slow angle maths.
export type RGB = [number, number, number];

export interface SkyLight {
  sun: RGB; // direction towards the sun or moon: east, up, south
  sunC: RGB; // its light, linear
  zenith: RGB; // light from straight above, linear
  rim: RGB; // light from the horizon, linear
  ground: RGB; // average colour of the land, linear
  cloud: number; // 0 clear, 1 overcast: spreads the light evenly
}

export const SKY_W = 24, SKY_H = 24;
// sharp for ice and water, softer for wet rock, softest for dry ground, and all light over half the sky for shade
export const SKY_LAYERS = 4;
const SHARPNESS = [0, 60, 10]; // cosine power of each reflection; 0 = no blur. The last layer has plain diffuse light

/** Direction through the middle of a panorama pixel. Straight up is in the middle, straight down in the corners. */
export function skyDirection(x: number, y: number): RGB {
  const u = ((x + 0.5) / SKY_W) * 2 - 1, v = ((y + 0.5) / SKY_H) * 2 - 1, up = 1 - Math.abs(u) - Math.abs(v);
  const e = up < 0 ? (1 - Math.abs(v)) * Math.sign(u) : u, s = up < 0 ? (1 - Math.abs(u)) * Math.sign(v) : v, l = Math.hypot(e, up, s);
  return [e / l, up / l, s / l];
}

const dot = (a: RGB, b: RGB) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Light arriving from one direction. */
export function skyLight(d: RGB, s: SkyLight): RGB {
  const up = Math.max(0, d[1]), high = Math.pow(up, 0.45), near = Math.max(0, dot(d, s.sun));
  const glow = (0.35 * near ** 4 + 1.1 * near ** 32) * (1 - 0.75 * s.cloud);
  // below the horizon: land lit by the sun and the sky
  const lit = Math.max(0, s.sun[1]) * 0.8;
  return [0, 1, 2].map((i) => {
    const clear = s.rim[i] + (s.zenith[i] - s.rim[i]) * high, flat = (s.rim[i] + s.zenith[i]) / 2;
    const above = clear + (flat - clear) * s.cloud + s.sunC[i] * glow;
    const below = s.ground[i] * (s.sunC[i] * lit + flat);
    const t = Math.min(1, Math.max(0, d[1] * 5 + 0.5));
    return below + (above - below) * t;
  }) as RGB;
}

const PIXELS = SKY_W * SKY_H;
let blur: Float32Array[] | undefined;

/** How much every pixel adds to every other one, for each blurred layer. Worked out once. */
function blurs() {
  if (blur) return blur;
  const dirs = Array.from({ length: PIXELS }, (_, i) => skyDirection(i % SKY_W, Math.floor(i / SKY_W)));
  const size = dirs.map((d) => (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2])) ** 3); // how much sky a pixel covers
  blur = [...SHARPNESS.slice(1), 1].map((power) => {
    const w = new Float32Array(PIXELS * PIXELS);
    for (let a = 0; a < PIXELS; a++) {
      let sum = 0;
      for (let b = 0; b < PIXELS; b++) { const c = dot(dirs[a], dirs[b]); if (c > 0) sum += w[a * PIXELS + b] = c ** power * size[b]; }
      for (let b = 0; b < PIXELS; b++) w[a * PIXELS + b] /= sum;
    }
    return w;
  });
  return blur;
}

/** The panorama and its blurred copies, RGBA, one layer after the other. */
export function skyPixels(s: SkyLight): Float32Array {
  const out = new Float32Array(PIXELS * SKY_LAYERS * 4);
  for (let i = 0; i < PIXELS; i++) out.set([...skyLight(skyDirection(i % SKY_W, Math.floor(i / SKY_W)), s), 1], i * 4);
  blurs().forEach((w, n) => {
    for (let a = 0, o = (n + 1) * PIXELS * 4; a < PIXELS; a++, o += 4) {
      let r = 0, g = 0, b = 0;
      for (let q = 0, i = a * PIXELS; q < PIXELS * 4; q += 4, i++) { const k = w[i]; r += k * out[q]; g += k * out[q + 1]; b += k * out[q + 2]; }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 1;
    }
  });
  return out;
}

/** The colour grade of the hour: what dark and bright tones lean towards, and how strong the colours are. */
export interface Grade { dark: RGB; bright: RGB; colour: number }

const blend = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;

export function gradeAt(high: number, night: number, weather: string): Grade {
  const low = (1 - high) * (1 - night); // the hour around sunrise and sunset
  const dark = blend(blend([0.97, 0.995, 1.05], [0.95, 0.97, 1.1], low), [0.92, 0.98, 1.12], night);
  const bright = blend(blend([1.01, 1.003, 0.985], [1.06, 1, 0.91], low), [0.96, 1, 1.05], night);
  const grey = weather === 'clear' ? 0 : weather === 'haze' ? 0.12 : 0.22;
  return { dark, bright, colour: 1.05 + 0.08 * low - 0.25 * night - grey };
}
