import peaksJson from '../data/peaks.json';
import terrainJson from '../data/terrain.json';
import walks from '../data/walks.json';

export interface Peak {
  id: string; // url slug
  n: string; // name
  e: number; // published height, m
  la: number;
  lo: number;
  g: string; // range group: Karakoram, Himalaya, Hindu Kush, South and west
  s?: string; // sub-range
  u?: string; // Urdu name
  a?: string; // other spellings
}

export interface TerrainMeta {
  b: [number, number, number, number]; // lon/lat box: west, south, east, north
  km?: number;
  summit?: [number, number]; // row, column of the summit in the model
  raw?: number; // highest terrain value near the summit, m
  pub?: number; // published height, m
  n?: number; // grid points per side
  ok?: boolean; // false when the terrain does not confirm the published height
  route?: [number, number, number, number][]; // row, column, height m, km from start
  w?: number;
  h?: number;
}

export const PEAKS = peaksJson as Peak[];
export const TERRAIN = terrainJson as unknown as Record<string, TerrainMeta>;
export const BY: Record<string, Peak> = Object.fromEntries(PEAKS.map((p) => [p.id, p]));

// Peaks whose guide was researched and written by hand, up to its goal
export const WRITTEN = new Set(['makra', 'k2', 'nanga', 'miranjani', 'mushkpuri', 'pir-chinasi', 'tilla-jogian', 'ganga-choti', 'musa-ka-musalla', 'rakaposhi', 'rush', 'mingli-sar', 'khosar-gang', 'tirich']);
// Every peak with a page under /guides/: the ones above, and the mapped walks towards other peaks (scripts/approaches.py)
export const GUIDES = new Set([...WRITTEN, ...walks]);

/** The guide of a peak: its walk, or its tour from the air when there is no walk. */
export const peakUrl = (p: Peak | string) => {
  const id = typeof p === 'string' ? p : p.id;
  return GUIDES.has(id) ? `/guides/${id}/` : `/tours/${id}/`;
};

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export const distKm = (a: Peak, b: Peak) =>
  Math.hypot((a.la - b.la) * 111.2, (a.lo - b.lo) * 111.32 * Math.cos((a.la * Math.PI) / 180));

export const nearest = (p: Peak, n = 5) =>
  PEAKS.filter((q) => q !== p)
    .map((q) => ({ peak: q, km: distKm(p, q) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);

export const coords = (p: Peak) => `${p.la.toFixed(2)}° N, ${p.lo.toFixed(2)}° E`;
