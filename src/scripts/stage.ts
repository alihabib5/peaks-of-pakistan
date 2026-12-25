// Opens a 3D scene in a page: shows progress, survives a weak connection and says so when it cannot load.
type EngineModule = typeof import('./engine');

const TRIES = 3; // downloads per terrain model
const PAUSE = 1000; // ms before the second try, doubled for the third
const STALL = 20000; // ms without any data before a download counts as stuck
const models = new Map<string, Promise<Blob>>();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One download of a terrain model. Gives up when nothing arrives for a while. */
async function download(k: string, progress?: (share: number) => void): Promise<Blob> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALL);
  try {
    const res = await fetch(`/terrain/${k}.webp`, { signal: stop.signal });
    if (!res.ok || !res.body) throw new Error(`terrain ${k}: HTTP ${res.status}`);
    const size = Number(res.headers.get('content-length')), reader = res.body.getReader(), parts: BlobPart[] = [];
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(parts, { type: 'image/webp' });
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), STALL);
      parts.push(value);
      got += value.length;
      if (size) progress?.(Math.min(1, got / size));
    }
  } finally {
    clearTimeout(timer);
  }
}

async function downloadPatiently(k: string, progress?: (share: number) => void): Promise<Blob> {
  for (let n = 1; ; n++) {
    try {
      return await download(k, progress);
    } catch (e) {
      if (n === TRIES) throw new DownloadError(`terrain ${k}`, { cause: e });
      await wait(PAUSE * 2 ** (n - 1));
    }
  }
}

/** A terrain model from public/terrain, downloaded once per page. A failed one can be asked for again. */
export function terrain(k: string, progress?: (share: number) => void): Promise<Blob> {
  const had = models.get(k);
  if (had) return had;
  const p = downloadPatiently(k, progress);
  models.set(k, p);
  p.catch(() => models.delete(k));
  return p;
}

/** WebGL available? */
export function canWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** A terrain model that could not be downloaded, as opposed to one that could not be drawn. */
export class DownloadError extends Error {}

function offerRetry(box: HTMLElement) {
  box.innerHTML = '<p>The 3D view did not load. Check your connection.</p><button type="button" class="btn">Try again</button>';
  box.querySelector('button')!.onclick = () => {
    if (navigator.onLine) location.reload();
    else box.querySelector('p')!.textContent = 'You are still offline. The 3D view needs a connection.'; // a reload would lose the text
  };
}

/** Show a scene in a stage. The engine and the terrain model download side by side; early runs as soon as the engine is there.
 *  Returns false when there is no 3D. */
export async function openStage(stage: HTMLElement, model: string, run: (engine: EngineModule) => Promise<void>, early?: (engine: EngineModule) => void): Promise<boolean> {
  const box = document.createElement('div');
  box.className = 'load';
  box.setAttribute('role', 'status');
  stage.append(box);
  if (!canWebGL()) {
    box.textContent = '3D is not available on this device. The rest of the page still works.';
    return false;
  }
  box.innerHTML = 'Loading terrain <span aria-hidden="true"></span>';
  try {
    const ready = terrain(model, (share) => (box.lastElementChild!.textContent = `${Math.round(share * 100)}%`));
    ready.catch(() => {}); // reported below, by whichever download is awaited first
    const engine = await import('./engine');
    early?.(engine);
    await ready;
    await run(engine);
    box.remove();
    return true;
  } catch (e) {
    console.error('3D view', model, e);
    offerRetry(box);
    return false;
  }
}
