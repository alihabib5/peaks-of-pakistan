// Interactive map of the peaks. The relief is one scaled image; dots and names are drawn on a canvas above it.
interface Dot { id: string; n: string; e: number; x: number; y: number; g: string; s: string; f: 0 | 1; u: string }
interface City { n: string; x: number; y: number; k: number }
interface Rect { x: number; y: number; w: number; h: number }
export interface PeakMap {
  /** Dim every peak not in the set. */
  only(ids: Set<string> | null): void;
  /** Move to show these peaks, or the whole country when empty. */
  fit(ids?: Set<string>): void;
  /** Mark one peak without opening it. */
  hot(id?: string): void;
  /** Show one range, or all when empty. */
  range(g: string): void;
}

const MAX = 4; // screen pixels per map unit
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const made = new WeakMap<HTMLElement, PeakMap>();

export function initMap(el: HTMLElement): PeakMap {
  const old = made.get(el);
  if (old) return old;

  const $ = <T extends Element>(s: string) => el.querySelector(s) as T;
  const D = JSON.parse($<HTMLElement>('.mdata').textContent!) as { w: number; h: number; peaks: Dot[]; cities: City[] };
  const world = $<HTMLElement>('.world'), base = $<HTMLImageElement>('.base'), north = $<HTMLImageElement>('.north'), card = $<HTMLElement>('.mcard');
  const cv = $<HTMLCanvasElement>('canvas'), ctx = cv.getContext('2d')!;
  const css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(`--${n}`).trim();
  const C = { ink: col('ink'), night: col('night'), paper: col('paper'), cream: col('cream'), hot: col('apricot') };
  const still = matchMedia('(prefers-reduced-motion:reduce)');

  let W = 0, H = 0, dpr = 1, kmin = 0.1;
  // The widest view keeps every peak in frame: centred on them from west to east, and held to the northern edge.
  const xs = D.peaks.map((d) => d.x), wide = (Math.min(...xs) + Math.max(...xs)) / 2;
  const v = { x: wide, y: 0, k: 0 }; // map point at the centre, and the scale
  let shown: Set<string> | null = null, sel: Dot | undefined, over: Dot | undefined;
  let labels: { d: Dot; r: Rect }[] = [];
  let queued = 0, anim = 0;

  const on = (d: Dot) => !shown || shown.has(d.id);
  const px = (d: { x: number; y: number }) => [(d.x - v.x) * v.k + W / 2, (d.y - v.y) * v.k + H / 2];
  const radius = (d: Dot) => (d.f ? 6 : 2.4 + clamp((d.e - 3000) / 5000, 0, 1) * 1.8) * clamp(0.85 + v.k * 0.35, 1, 1.7);

  function bound() {
    v.k = clamp(v.k, kmin, MAX);
    v.x = clamp(v.x, W / 2 / v.k, D.w - W / 2 / v.k);
    v.y = clamp(v.y, H / 2 / v.k, D.h - H / 2 / v.k);
  }

  let sharp = false;
  /** Swap the small phone picture for the full one, once that has arrived: a lost connection keeps the small one. */
  function sharpen() {
    if (sharp || !base.srcset) return;
    sharp = true;
    const full = new Image();
    full.onload = () => base.removeAttribute('srcset');
    full.onerror = () => (sharp = false);
    full.src = base.src;
  }

  function draw() {
    queued = 0;
    if (!W) return;
    bound();
    world.style.transform = `translate(${W / 2 - v.x * v.k}px,${H / 2 - v.y * v.k}px) scale(${v.k})`;
    // At the widest view a vertical swipe scrolls the page; once zoomed in, one finger moves the map.
    el.style.touchAction = v.k > kmin * 1.02 ? 'none' : 'pan-y';
    // phones start with a small picture: swap in the full one when zooming
    if (v.k > kmin * 1.15) sharpen();
    if (north.hidden && v.k * dpr > 1.25) {
      north.hidden = false;
      north.src = north.dataset.src!;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const inside = (x: number, y: number, m = 12) => x > -m && y > -m && x < W + m && y < H + m;

    for (const d of [...D.peaks].reverse()) {
      const [x, y] = px(d);
      if (!inside(x, y)) continue;
      const active = d === sel || d === over, r = radius(d) + (active ? 3 : 0);
      ctx.globalAlpha = on(d) ? 1 : 0.18;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = d.f || active ? C.hot : C.paper;
      ctx.strokeStyle = C.night;
      ctx.lineWidth = d.f || active ? 2.5 : 1.5;
      ctx.stroke();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Names: the marked peak first, then the most important ones that fit without touching.
    labels = [];
    const taken: Rect[] = [];
    const free = (a: Rect) => taken.every((b) => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
    const room = clamp(Math.round((W * H) / 26000), 5, 18);
    ctx.textBaseline = 'middle';
    ctx.font = '650 13px "Archivo Variable", system-ui, sans-serif';
    const first = [over, sel].filter((d): d is Dot => !!d);
    for (const d of [...first, ...D.peaks]) {
      if (labels.length >= room) break;
      if (!on(d) || labels.some((l) => l.d === d)) continue;
      const [x, y] = px(d);
      if (!inside(x, y, 0)) continue;
      const w = ctx.measureText(d.n).width + 18, h = 24;
      const r = { x: clamp(x - w / 2, 4, W - w - 4), y: y - radius(d) - h - 8, w, h };
      if (r.y < 4) r.y = y + radius(d) + 8;
      const must = first.includes(d);
      if (!must && !free({ x: r.x - 6, y: r.y - 4, w: w + 12, h: h + 10 })) continue;
      taken.push(r);
      labels.push({ d, r });
      ctx.fillStyle = must ? C.night : C.hot;
      ctx.beginPath(); ctx.roundRect(r.x, r.y + 2.5, w, h, 12); ctx.fill();
      ctx.fillStyle = must ? C.hot : C.cream;
      ctx.beginPath(); ctx.roundRect(r.x, r.y, w, h, 12); ctx.fill();
      ctx.fillStyle = C.ink;
      ctx.fillText(d.n, r.x + 9, r.y + h / 2 + 1);
    }

    ctx.font = '500 13px "Archivo Variable", system-ui, sans-serif';
    ctx.lineJoin = 'round';
    for (const c of D.cities) {
      const [x, y] = px(c), w = ctx.measureText(c.n).width;
      if (v.k < c.k || !inside(x, y, 0)) continue;
      const left = x + w + 14 > W, r = { x: left ? x - w - 9 : x + 9, y: y - 9, w, h: 18 };
      if (!free(r)) continue;
      ctx.fillStyle = C.cream; ctx.strokeStyle = C.night;
      ctx.lineWidth = 2; ctx.strokeRect(x - 3, y - 3, 6, 6); ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.lineWidth = 3.5; ctx.strokeText(c.n, r.x, y + 1); ctx.fillText(c.n, r.x, y + 1);
      taken.push(r);
    }
  }
  const ask = () => { queued ||= requestAnimationFrame(draw); };

  function go(x: number, y: number, k: number) {
    cancelAnimationFrame(anim);
    k = clamp(k, kmin, MAX);
    x = clamp(x, W / 2 / k, D.w - W / 2 / k);
    y = clamp(y, H / 2 / k, D.h - H / 2 / k);
    if (still.matches || !W) { Object.assign(v, { x, y, k }); ask(); return; }
    const a = { ...v }, t0 = performance.now();
    const step = (now: number) => {
      const t = clamp((now - t0) / 600, 0, 1), s = t * t * (3 - 2 * t);
      v.k = a.k * (k / a.k) ** s;
      // move the centre in step with the scale, so the flight goes straight to its target
      const m = Math.abs(k - a.k) < 1e-4 ? s : (1 / a.k - 1 / v.k) / (1 / a.k - 1 / k);
      v.x = a.x + (x - a.x) * m;
      v.y = a.y + (y - a.y) * m;
      ask();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  /** Zoom while the map point under (sx, sy) stays put. */
  const zoomed = (sx: number, sy: number, k: number) => {
    k = clamp(k, kmin, MAX);
    const mx = v.x + (sx - W / 2) / v.k, my = v.y + (sy - H / 2) / v.k;
    return [mx - (sx - W / 2) / k, my - (sy - H / 2) / k, k] as const;
  };

  function pick(d?: Dot) {
    sel = d;
    card.hidden = !d;
    el.classList.toggle('open', !!d);
    if (d) {
      card.querySelector('b')!.textContent = d.n;
      card.querySelector('span')!.textContent = `${d.e.toLocaleString('en-US')} m, ${d.s}`;
      const a = card.querySelector('a')!;
      a.textContent = d.f ? 'Walk the route' : 'Take the 3D tour';
      a.href = d.u;
      a.setAttribute('aria-label', `${a.textContent}: ${d.n}`);
      // keep the chosen dot clear of its own card
      const [x, y] = px(d), low = H - card.offsetHeight - 40;
      if (y > low || y < 40 || x < 30 || x > W - 70) go(d.x, d.y + (H * 0.12) / v.k, Math.max(v.k, kmin * 1.3));
    }
    ask();
  }

  const near = (x: number, y: number, reach: number) => D.peaks.filter(on)
    .map((d) => { const [a, b] = px(d); return { d, r: Math.hypot(a - x, b - y) }; })
    .filter((h) => h.r <= reach).sort((a, b) => a.r - b.r);
  const named = (x: number, y: number) => labels.find(({ r }) => x > r.x - 3 && x < r.x + r.w + 3 && y > r.y - 4 && y < r.y + r.h + 4)?.d;

  function tap(x: number, y: number, touch: boolean) {
    const label = named(x, y);
    if (label) return pick(label);
    const hits = near(x, y, touch ? 26 : 13);
    // Several dots under one fingertip: move closer to them instead of guessing.
    const tight = hits.filter((h) => h.r < (touch ? 16 : 8));
    if (tight.length > 2 && v.k < MAX * 0.7) return go(v.x + (x - W / 2) / v.k, v.y + (y - H / 2) / v.k, v.k * 2.6);
    pick(hits[0]?.d);
  }

  // pointers: one drags, two pinch
  const P = new Map<number, { x: number; y: number }>();
  let moved = false, start = { x: 0, y: 0 }, box = el.getBoundingClientRect();
  const at = (e: PointerEvent | MouseEvent) => ({ x: e.clientX - box.left, y: e.clientY - box.top });
  const ui = (e: Event) => !!(e.target as Element).closest('.mzoom,.mcard');
  el.addEventListener('pointerdown', (e) => {
    if (ui(e) || e.button) return;
    box = el.getBoundingClientRect();
    cancelAnimationFrame(anim);
    if (!P.size) moved = false; else moved = true;
    P.set(e.pointerId, at(e));
    if (P.size === 1) start = at(e);
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    const p = P.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'mouse') return;
      box = el.getBoundingClientRect();
      const q = at(e), d = ui(e) ? undefined : named(q.x, q.y) ?? near(q.x, q.y, 13)[0]?.d;
      if (d !== over) { over = d; el.classList.toggle('point', !!d); ask(); }
      return;
    }
    const q = at(e);
    if (!moved && Math.hypot(q.x - start.x, q.y - start.y) < 6) return;
    moved = true;
    const other = [...P].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const was = Math.hypot(p.x - other.x, p.y - other.y), now = Math.hypot(q.x - other.x, q.y - other.y);
      if (was > 0) [v.x, v.y, v.k] = zoomed((p.x + other.x) / 2, (p.y + other.y) / 2, (v.k * now) / was);
      v.x -= (q.x - p.x) / 2 / v.k;
      v.y -= (q.y - p.y) / 2 / v.k;
    } else {
      v.x -= (q.x - p.x) / v.k;
      v.y -= (q.y - p.y) / v.k;
    }
    P.set(e.pointerId, q);
    bound();
    ask();
  });
  el.addEventListener('pointerup', (e) => {
    if (!P.delete(e.pointerId)) return;
    if (!moved && !P.size) { const q = at(e); tap(q.x, q.y, e.pointerType !== 'mouse'); }
  });
  el.addEventListener('pointercancel', (e) => P.delete(e.pointerId));
  el.addEventListener('pointerleave', () => { if (over) { over = undefined; ask(); } });
  // A plain wheel scrolls the page; Ctrl or Cmd with the wheel, and a trackpad pinch, zoom the map.
  el.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    cancelAnimationFrame(anim);
    box = el.getBoundingClientRect();
    const q = at(e);
    [v.x, v.y, v.k] = zoomed(q.x, q.y, v.k * Math.exp(-clamp(e.deltaY, -60, 60) * 0.008));
    ask();
  }, { passive: false });
  el.addEventListener('dblclick', (e) => { if (!ui(e) && !sel) { const q = at(e); go(...zoomed(q.x, q.y, v.k * 2)); } });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sel) { pick(); el.focus(); return; }
    if (e.target !== el || e.ctrlKey || e.metaKey || e.altKey) return;
    const s = 90 / v.k, m = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, number[]>)[e.key];
    if (m) go(v.x + m[0], v.y + m[1], v.k);
    else if (e.key === '+' || e.key === '=') go(v.x, v.y, v.k * 1.7);
    else if (e.key === '-') go(v.x, v.y, v.k / 1.7);
    else return;
    e.preventDefault();
  });
  $<HTMLElement>('.mzoom').addEventListener('click', (e) => {
    const m = (e.target as Element).closest<HTMLElement>('[data-m]')?.dataset.m;
    if (m === 'in') go(v.x, v.y, v.k * 1.8);
    else if (m === 'out') go(v.x, v.y, v.k / 1.8);
    else if (m === 'all') { pick(); el.dispatchEvent(new CustomEvent('map:all')); api.fit(); }
  });
  $<HTMLElement>('.mx').addEventListener('click', () => { pick(); el.focus({ preventScroll: true }); });

  const api: PeakMap = {
    only(ids) { shown = ids; if (sel && !on(sel)) pick(); ask(); },
    fit(ids) {
      const d = ids ? D.peaks.filter((p) => ids.has(p.id)) : [];
      if (!d.length) return go(wide, 0, kmin);
      const xs = d.map((p) => p.x), ys = d.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      go((x0 + x1) / 2, (y0 + y1) / 2, Math.min((W - 90) / (x1 - x0 || 1), (H - 110) / (y1 - y0 || 1), d.length > 1 ? 3.4 : 1.8));
    },
    hot(id) { over = id ? D.peaks.find((p) => p.id === id) : undefined; ask(); },
    range(g) {
      const ids = g ? new Set(D.peaks.filter((p) => p.g === g).map((p) => p.id)) : null;
      pick();
      api.only(ids);
      api.fit(ids ?? undefined);
    },
  };

  new ResizeObserver(() => {
    const whole = !v.k || v.k <= kmin * 1.01;
    W = el.clientWidth; H = el.clientHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    if (!W || !H) return;
    kmin = Math.max(W / D.w, H / D.h);
    if (whole) Object.assign(v, { x: wide, y: 0, k: kmin });
    cv.width = W * dpr; cv.height = H * dpr;
    draw();
  }).observe(el);
  document.fonts?.ready.then(ask);
  made.set(el, api);
  return api;
}
