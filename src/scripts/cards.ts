// Pictures on peak and guide cards, drawn one at a time as they come into view.
import { TERRAIN, BY } from '../lib/peaks';
import { relief } from './relief';
import { canWebGL, DownloadError } from './stage';

type Draw = (c: HTMLCanvasElement) => Promise<void>;
const flat: Draw = (c) => relief(c, TERRAIN, BY);

// Returns a function to call once the way to draw is known; until then nothing is drawn.
export function watchCards(selector: string): (draw?: Draw) => void {
  let start!: (d: Draw) => void;
  const ready = new Promise<Draw>((r) => (start = r));
  let chain: Promise<void> = Promise.resolve();
  const drawOne = async (c: HTMLCanvasElement) => {
    const draw = await ready;
    const failed = (e: unknown) => console.error('card picture', c.dataset.k, e);
    try { await draw(c); } catch (e) { await (e instanceof DownloadError ? failed(e) : flat(c).catch(failed)); }
    c.classList.add('drawn'); // fades the picture in
  };
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) {
      io.unobserve(e.target);
      chain = chain.then(() => drawOne(e.target as HTMLCanvasElement));
    }
  }, { rootMargin: '300px', scrollMargin: '300px' } as IntersectionObserverInit);
  document.querySelectorAll<HTMLCanvasElement>(selector).forEach((c) => io.observe(c));
  return (draw = flat) => start(draw);
}

// Flat pictures, for pages that already run a 3D scene.
export const reliefCards = (selector: string) => watchCards(selector)();

// 3D pictures, for pages without one.
export async function sceneCards(selector: string) {
  const start = watchCards(selector);
  if (!canWebGL()) return start();
  try {
    const { createEngine } = await import('./engine');
    const G = createEngine(TERRAIN, BY);
    start((c) => G.thumb(c));
  } catch (e) {
    console.error(e);
    start();
  }
}
