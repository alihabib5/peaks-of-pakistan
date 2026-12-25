// Home: the K2 hero scene and 3D stills for the featured cards.
import { TERRAIN, BY, peakUrl } from '../lib/peaks';
import { HOME_TAGS } from '../data/guides';
import { relief } from './relief';
import { initMap } from './map';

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
  const cards = [...document.querySelectorAll<HTMLCanvasElement>('#fgrid canvas')];
  let draw: (c: HTMLCanvasElement) => Promise<void> = (c) => relief(c, TERRAIN, BY);
  let ready: () => void;
  const booted = new Promise<void>((r) => (ready = r));
  let chain = Promise.resolve();
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) {
      io.unobserve(e.target);
      const c = e.target as HTMLCanvasElement;
      // one card at a time, after the engine is up
      chain = chain.then(() => booted).then(() => draw(c)).catch(() => relief(c, TERRAIN, BY).catch(() => {}));
    }
  }, { rootMargin: '300px', scrollMargin: '300px' } as IntersectionObserverInit);
  cards.forEach((c) => io.observe(c));

  // The map is the first screen: let it load before building the 3D view below it.
  if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
  try {
    const { createEngine, canWebGL, noWebGL } = await import('./engine');
    if (!canWebGL()) { noWebGL(hero); ready!(); return; }
    const G = createEngine(TERRAIN, BY);
    draw = (c) => G.thumb(c);
    ready!();
    const n = BY.k2;
    await G.show('home', 'k2', hero, {
      look: n,
      tags: HOME_TAGS.map(([id, label]) => ({ label, la: BY[id].la, lo: BY[id].lo, href: peakUrl(id) })),
    });
  } catch (e) {
    console.error(e);
    ready!();
  }
}
