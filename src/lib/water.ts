// The real lakes and rivers inside a terrain model (scripts/water.py), turned into a map of distances to the shore.
import wet from '../data/wet.json';

export interface Water { silt?: number; shores: number[][] }
export type Box = [number, number, number, number]; // west, south, east, north
export const SHORE_M = 64; // distances are kept up to this far from the shore

const MODELS = new Set(wet);

/** The water of a model, or null. The outlines are only downloaded for models that have some. */
export async function waterOf(model: string): Promise<Water | null> {
  if (!MODELS.has(model)) return null;
  const { shores, models } = (await import('../data/water.json')).default as { shores: number[][]; models: Record<string, { silt?: number; shores: number[] }> };
  return { ...models[model], shores: models[model].shores.map((i) => shores[i]) };
}

/** Distance to the nearest shore for every grid point, as bytes: 0 is far on land, 128 the shore, 255 far out on the water. */
export function shoreMap(shores: number[][], W: number, H: number, b: Box, cell: number): Uint8Array {
  const near = new Float32Array(W * H).fill(SHORE_M), inside = new Uint8Array(W * H), reach = Math.ceil(SHORE_M / cell);
  for (const line of shores) {
    const x = line.filter((_, i) => i % 2 === 0).map((lon) => ((lon - b[0]) / (b[2] - b[0])) * (W - 1));
    const y = line.filter((_, i) => i % 2 === 1).map((lat) => ((b[3] - lat) / (b[3] - b[1])) * (H - 1));
    const crossings = new Map<number, number[]>();
    for (let i = 0; i < x.length - 1; i++) {
      const [x0, y0, x1, y1] = [x[i], y[i], x[i + 1], y[i + 1]], dx = x1 - x0, dy = y1 - y0, len = dx * dx + dy * dy || 1;
      for (let r = Math.max(0, Math.ceil(Math.min(y0, y1))); r < Math.min(H, Math.max(y0, y1)); r++) {
        if (y0 <= r === y1 <= r) continue;
        crossings.set(r, [...(crossings.get(r) ?? []), x0 + ((r - y0) / dy) * dx]);
      }
      for (let r = Math.max(0, Math.floor(Math.min(y0, y1)) - reach); r <= Math.min(H - 1, Math.ceil(Math.max(y0, y1)) + reach); r++) {
        for (let c = Math.max(0, Math.floor(Math.min(x0, x1)) - reach); c <= Math.min(W - 1, Math.ceil(Math.max(x0, x1)) + reach); c++) {
          const t = Math.min(1, Math.max(0, ((c - x0) * dx + (r - y0) * dy) / len)), d = Math.hypot(c - x0 - t * dx, r - y0 - t * dy) * cell;
          if (d < near[r * W + c]) near[r * W + c] = d;
        }
      }
    }
    for (const [r, at] of crossings) {
      at.sort((p, q) => p - q);
      for (let i = 0; i + 1 < at.length; i += 2) for (let c = Math.max(0, Math.ceil(at[i])); c <= Math.min(W - 1, at[i + 1]); c++) inside[r * W + c] = 1;
    }
  }
  return Uint8Array.from(near, (d, i) => Math.min(255, Math.round(128 + ((inside[i] ? d : -d) / SHORE_M) * 127)));
}

const STILL_M = 25; // a lake whose heights differ by more than this in the data is a river, or lies on a dam
const RIM = 0.05; // the outer part of a model, where the land fades into the sky

/**
 * Lakes are flat, but the measured heights on them are not. Gives the heights with every still lake at its own level, and
 * the level of the largest one that is not at the edge of the model: the lake that mirrors the mountains. Null: no such lake.
 */
export function stillLakes(h: Float32Array, shores: number[][], W: number, H: number, b: Box, cell: number): { h: Float32Array; level: number | null } {
  const flat = Float32Array.from(h);
  let level: number | null = null, most = 0;
  for (const shore of shores) {
    const map = shoreMap([shore], W, H, b, cell), inside: number[] = [];
    for (let i = 0; i < map.length; i++) if (map[i] >= 128) inside.push(i);
    const sorted = inside.map((i) => h[i]).sort((p, q) => p - q), at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)];
    if (sorted.length < 4 || at(0.9) - at(0.1) > STILL_M) continue;
    for (const i of inside) flat[i] = at(0.5);
    const shown = inside.filter((i) => { const x = (i % W) / W, y = Math.floor(i / W) / H; return Math.min(x, 1 - x, y, 1 - y) > RIM; }).length;
    if (shown > most) { most = shown; level = at(0.5); }
  }
  return { h: flat, level };
}
