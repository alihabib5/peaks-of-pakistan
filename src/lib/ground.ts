// What the ground of each mountain is made of: the look of its rock, and whether its valleys hold ice.
export interface Ground {
  rock: [string, string]; // two colours that mix across the faces
  dip: [number, number, number]; // which way the rock layers lie: their "up"
  layers: number; // how clearly the layers show, 0 to 1
  ice: number; // height, m, above which flat valley ground is glacier
  farm: number; // 1 where the land below is ploughed
}

const ROCK: Record<string, Pick<Ground, 'rock' | 'layers'>> = {
  Karakoram: { rock: ['#857a6d', '#6e6d70'], layers: 0.65 },
  Himalaya: { rock: ['#8a7d6c', '#706d6a'], layers: 0.8 },
  'Hindu Kush': { rock: ['#75706b', '#5d6067'], layers: 0.7 },
  'South and west': { rock: ['#a08a68', '#8a7158'], layers: 1 },
};
const GLACIER_COUNTRY = 6000; // peaks above this height, m, stand among glaciers
export const NEVER = 99999; // no glaciers here
const ICE_FROM = 4200; // the usual height; many tongues reach lower, but so do meadows, and the terrain cannot tell them apart
const BALTORO_FROM = 3450; // the Baltoro ends just above Paiju camp, 3,385 m
const BALTORO = ['k2', 'lobsang-spire', 'great-trango-tower', 'trango-monk', 'uli-biaho', 'paiju-peak', 'muztagh-tower', 'biale', 'marble-peak', 'mitre-peak'];
// Mingli Sar: its trek crosses Shimshal Pass, high grassland
const ICE: Record<string, number> = { 'mingli-sar': NEVER, ...Object.fromEntries(BALTORO.map((id) => [id, BALTORO_FROM])) };
const FARMED = new Set(['tilla-jogian']);

/** A steady number from a name, 0 to 1, so that each mountain keeps its own layers. */
const steady = (s: string) => ([...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0) / 2 ** 32;

export function groundOf(id: string, group = 'Karakoram', height = 0): Ground {
  const turn = steady(id) * Math.PI * 2, tilt = 0.18 + 0.4 * steady(`${id} tilt`);
  return {
    ...(ROCK[group] ?? ROCK.Karakoram),
    dip: [Math.cos(turn) * Math.sin(tilt), Math.cos(tilt), Math.sin(turn) * Math.sin(tilt)],
    ice: ICE[id] ?? (height >= GLACIER_COUNTRY ? ICE_FROM : NEVER),
    farm: FARMED.has(id) ? 1 : 0,
  };
}
