// Peak page: a turnable 3D model of the peak's terrain.
import { TERRAIN, BY } from '../lib/peaks';

export async function initPeak() {
  const stage = document.getElementById('pstage')!;
  const id = stage.dataset.id!, focus = { la: +stage.dataset.la!, lo: +stage.dataset.lo! };
  const zoom = stage.querySelector('.zoom') as HTMLElement;
  try {
    const { createEngine, canWebGL, noWebGL } = await import('./engine');
    if (!canWebGL()) {
      noWebGL(stage);
      zoom.hidden = true;
      (stage.querySelector('.hint') as HTMLElement).hidden = true;
      return;
    }
    const G = createEngine(TERRAIN, BY);
    zoom.onclick = (e) => { const c = (e.target as HTMLElement).closest('button')?.dataset.c; if (c) G.spin(c); };
    const tags = id === 'nanga'
      ? [{ label: 'Fairy Meadows', la: 35.38685, lo: 74.58416 }, { label: 'Nanga Parbat, 8,126 m', la: BY.nanga.la, lo: BY.nanga.lo }]
      : [];
    await G.show('peak', id, stage, { focus, tags });
  } catch (e) {
    console.error(e);
  }
}
