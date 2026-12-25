// 2D hillshade of a peak's terrain, used for the featured cards when WebGL is not available.
import type { Peak, TerrainMeta } from '../lib/peaks';
import { terrain } from './stage';

export async function relief(c: HTMLCanvasElement, TERRAIN: Record<string, TerrainMeta>, BY: Record<string, Peak>) {
  const k = c.dataset.k!, m = TERRAIN[k];
  const bm = await createImageBitmap(await terrain(`card/${k}`), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const N = bm.width, f = N / m.n!, o = document.createElement('canvas');
  o.width = N; o.height = bm.height;
  const x = o.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(bm, 0, 0);
  const d = x.getImageData(0, 0, N, bm.height).data;
  const H = (i: number) => (d[i * 4] * 256 + d[i * 4 + 1]) / 4;
  const B = (x: number, y: number) => {
    const a = Math.floor(x), b = Math.floor(y), fx = x - a, fy = y - b, i = b * N + a;
    return (H(i) * (1 - fx) + H(i + 1) * fx) * (1 - fy) + (H(i + N) * (1 - fx) + H(i + N + 1) * fx) * fy;
  };
  const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const W = c.width, Hh = c.height, g = c.getContext('2d')!, img = g.createImageData(W, Hh);
  const cell = (m.km! * 1000) / N, span = N * 0.8, sc = span / W;
  const y0 = Math.min(N - 2 - Hh * sc, Math.max(1, m.summit![0] * f - Hh * sc * 0.55)), x0 = Math.min(N - 2 - span, Math.max(1, m.summit![1] * f - span / 2));
  const arid = BY[k].g === 'South and west', snow = BY[k].e < 4300 ? 4600 : 4900, lx = -0.5, ly = -0.5, lz = 0.707;
  for (let v = 0; v < Hh; v++) for (let u = 0; u < W; u++) {
    const X = Math.min(N - 3, Math.max(1, x0 + u * sc)), Y = Math.min(N - 3, Math.max(1, y0 + v * sc)), e = B(X, Y);
    const dx = ((B(X + 1, Y) - B(X - 1, Y)) / (2 * cell)) * 1.6, dy = ((B(X, Y + 1) - B(X, Y - 1)) / (2 * cell)) * 1.6;
    const n = Math.hypot(dx, dy, 1), sh = Math.max(0, (-dx * lx - dy * ly + lz) / n), sl = 1 - 1 / n;
    let r: number, gg: number, b: number;
    if (arid) { r = 0.74; gg = 0.64; b = 0.5; } else { const t = Math.min(1, Math.max(0, (e - 2600) / 2200) + sl * 0.5); r = 0.42 + 0.18 * t; gg = 0.55 - 0.03 * t; b = 0.33 + 0.14 * t; }
    const w = ss(snow - 250, snow + 150, e) * (1 - ss(0.6, 0.85, sl));
    r += (0.94 - r) * w; gg += (0.95 - gg) * w; b += (0.97 - b) * w;
    const L = 0.3 + 0.85 * sh, p = (v * W + u) * 4;
    img.data[p] = Math.min(255, (r * L * 0.9 + 0.06) * 255);
    img.data[p + 1] = Math.min(255, (gg * L * 0.9 + 0.08) * 255);
    img.data[p + 2] = Math.min(255, (b * L * 0.9 + 0.12) * 255);
    img.data[p + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
