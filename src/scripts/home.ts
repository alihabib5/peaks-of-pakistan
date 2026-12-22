// Home: the Nanga Parbat hero scene and 3D stills for the featured cards.
import { TERRAIN, BY, peakUrl } from '../lib/peaks';
import { HOME_TAGS } from '../data/guides';
import { relief } from './relief';

export async function initHome() {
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
  }, { rootMargin: '300px' });
  cards.forEach((c) => io.observe(c));

  try {
    const { createEngine, canWebGL, noWebGL } = await import('./engine');
    if (!canWebGL()) { noWebGL(hero); ready!(); return; }
    const G = createEngine(TERRAIN, BY);
    draw = (c) => G.thumb(c);
    ready!();
    const n = BY.nanga;
    await G.show('home', 'nanga-home', hero, {
      look: n,
      tags: HOME_TAGS.map(([id, label]) => ({ label, la: BY[id].la, lo: BY[id].lo, href: peakUrl(id) })),
    });
  } catch (e) {
    console.error(e);
    ready!();
  }
}
