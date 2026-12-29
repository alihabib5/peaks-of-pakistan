// The patterns the 3D ground is drawn from, made in the browser: no picture files to download.
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const byte = (x: number) => clamp(Math.round(x * 255), 0, 255);

/** The same "random" numbers on every visit, 0 to 1. */
function dice(seed: number) {
  let r = seed;
  return () => (r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
}

export const NOISE_SIZE = 64;

/** Tileable 3D value noise with its gradient: 16 cells a side, 4 points a cell. RGBA = value, gradient x, y, z. */
export function noisePixels() {
  const C = 16, Q = 4, n = NOISE_SIZE, roll = dice(12345), v = Float32Array.from({ length: C * C * C }, roll), d = new Uint8Array(n * n * n * 4);
  const at = (x: number, y: number, z: number) => v[(z % C) * C * C + (y % C) * C + (x % C)];
  const f = [...Array(Q)].map((_, i) => i / Q), u = f.map((w) => w * w * w * (w * (w * 6 - 15) + 10)), g = f.map((w) => 30 * w * w * (w * (w - 2) + 1));
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) {
    const X = x >> 2, Y = y >> 2, Z = z >> 2, a = x & 3, b = y & 3, c = z & 3;
    const p = at(X, Y, Z), k1 = at(X + 1, Y, Z) - p, k2 = at(X, Y + 1, Z) - p, k3 = at(X, Y, Z + 1) - p;
    const k4 = at(X + 1, Y + 1, Z) - p - k1 - k2, k5 = at(X, Y + 1, Z + 1) - p - k2 - k3, k6 = at(X + 1, Y, Z + 1) - p - k1 - k3;
    const k7 = at(X + 1, Y + 1, Z + 1) - p - k1 - k2 - k3 - k4 - k5 - k6;
    d[o] = byte(p + k1 * u[a] + k2 * u[b] + k3 * u[c] + k4 * u[a] * u[b] + k5 * u[b] * u[c] + k6 * u[c] * u[a] + k7 * u[a] * u[b] * u[c]);
    d[o + 1] = byte(0.5 + (g[a] * (k1 + k4 * u[b] + k6 * u[c] + k7 * u[b] * u[c])) / 4);
    d[o + 2] = byte(0.5 + (g[b] * (k2 + k5 * u[c] + k4 * u[a] + k7 * u[c] * u[a])) / 4);
    d[o + 3] = byte(0.5 + (g[c] * (k3 + k6 * u[a] + k5 * u[b] + k7 * u[a] * u[b])) / 4);
  }
  return d;
}

export const CELL_SIZE = 512;
export const CELLS = 32; // cells along a side of the tile

/** Tileable round cells seen from above: tree crowns close up, boulders on scree, fields on a plain.
 *  RGBA = slope x, slope z, height of the dome, and a random number for the whole cell. */
export function cellPixels() {
  const n = CELL_SIZE, C = CELLS, q = n / C, roll = dice(777), d = new Uint8Array(n * n * 4);
  const px = Float32Array.from({ length: C * C }, () => 0.15 + 0.7 * roll()), pz = px.map(() => 0.15 + 0.7 * roll()), id = px.map(roll);
  const wrap = (i: number) => (i + C) % C;
  for (let z = 0, o = 0; z < n; z++) for (let x = 0; x < n; x++, o += 4) {
    const X = (x + 0.5) / q, Z = (z + 0.5) / q, i = X | 0, j = Z | 0;
    let best = 9, dx = 0, dz = 0, own = 0;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const c = wrap(b) * C + wrap(a), ex = X - a - px[c], ez = Z - b - pz[c], l = ex * ex + ez * ez;
      if (l < best) { best = l; dx = ex; dz = ez; own = id[c]; }
    }
    const h = Math.max(0, 1 - best / 0.5); // a dome that meets the ground 0.7 cells out
    d[o] = byte(0.5 - (h ? dx : 0) * 0.7); d[o + 1] = byte(0.5 - (h ? dz : 0) * 0.7); d[o + 2] = byte(h); d[o + 3] = byte(own);
  }
  return d;
}
