// Home: the K2 hero scene and 3D stills for the featured cards.
import { TERRAIN, BY, peakUrl } from '../lib/peaks';
import { HOME_TAGS } from '../data/guides';
import { watchCards } from './cards';
import { initMap } from './map';
import { openStage } from './stage';
import type { Engine } from './engine';

function initRanges() {
  const el = document.querySelector<HTMLElement>('#map .pmap')!, map = initMap(el);
  const chips = [...document.querySelectorAll<HTMLButtonElement>('#map .chips button')];
  const press = (g: string) => chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.g === g)));
  chips.forEach((c) => c.addEventListener('click', () => { press(c.dataset.g!); map.range(c.dataset.g!); }));
  el.addEventListener('map:all', () => { press(''); map.only(null); });
}

export async function initHome() {
  initRanges();
  const hero = document.getElementById('hero')!;
  const drawCards = watchCards('#fgrid canvas');

  // The map is the first screen: let it load before building the 3D view below it.
  if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
  let G: Engine;
  await openStage(hero, 'k2', async () => {
    await G.show('home', 'k2', hero, {
      look: BY.k2,
      tags: HOME_TAGS.map(([id, label]) => ({ label, la: BY[id].la, lo: BY[id].lo, href: peakUrl(id) })),
    });
  }, ({ createEngine }) => {
    G = createEngine(TERRAIN, BY);
    drawCards((c) => G.thumb(c)); // the cards need not wait for K2
  });
  drawCards(); // flat pictures, unless the 3D ones have already started
}
