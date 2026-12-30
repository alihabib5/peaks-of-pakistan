// Route guide: scroll drives the walker along the trail; profile chart, play, stop buttons and scene settings.
import { TERRAIN, BY } from '../lib/peaks';
import type { Settings, Engine, Tag, Room } from './engine';
import { openStage } from './stage';
import { clock, partOfDay } from '../lib/daylight';

const $ = <E extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as E;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// the same limits as the phone layout in global.css
const compact = matchMedia('(max-width:900px),(max-height:500px)'), sideways = matchMedia('(max-height:500px) and (orientation:landscape)');
const GLIDE = 110; // ms: how closely the walker follows the scroll position
const CLEAR = 0.3, FADED = 0.5; // a stop card starts to fade, and is gone, this far from its stop (1 = the next stop)
const PLAY = '<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M6 3.5v13l11-6.5z"/></svg>';
const PAUSE = '<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M5 4h3.6v12H5zm6.4 0H15v12h-3.6z"/></svg>';

interface GuideData {
  route: [number, number, number, number][];
  model: string;
  km: number;
  end: number;
  tod: number;
  look?: [number, number, number];
  scale?: number;
  air?: boolean; // a flight over the land, without a trail
  guess?: number; // km from which the line is an estimate
  stops: { k: number; n: string; e: number; c: [number, number, number, number?] }[];
  peaks?: { id: string; show: [number, number] }[];
  overview: [number, number, number];
}

export async function initGuide() {
  const D: GuideData = JSON.parse($('#guide-data').textContent!);
  const RT = D.route, KM = D.km, ST = D.stops, LAST = ST.length;
  const near = (k: number) => RT.reduce((a, r) => (Math.abs(r[3] - k) < Math.abs(a[3] - k) ? r : a));
  const hs = RT.map((r) => r[2]).concat(D.end), span = Math.max(...hs) - Math.min(...hs);
  const LO = Math.min(...hs) - span * 0.07, HI = Math.max(...hs) + span * 0.05; // height range of the profile
  const prog = { k: 0, s: 0 };
  let G: Engine | null = null;

  /* elevation profile */
  const ps = $<SVGSVGElement>('#psvg');
  let PX: ((k: number) => number) | null = null, PY: (e: number) => number;
  function drawProf() {
    const w = ps.clientWidth || 600, h = ps.clientHeight || 90;
    PX = (k) => 8 + (k / KM) * (w - 16);
    PY = (e) => h - 14 - ((e - LO) / (HI - LO)) * (h - 26);
    const line = (rows: typeof RT) => rows.map((r) => `${PX!(r[3]).toFixed(1)},${PY(r[2]).toFixed(1)}`).join(' ');
    const pts = line(RT), at = D.guess ?? KM, mapped = line(RT.filter((r) => r[3] <= at)), guessed = D.guess ? line(RT.filter((r) => r[3] >= at)) : '';
    // each stop can be tapped 22 px either side, but never past the middle to the next one
    const mid = (i: number, j: number) => (ST[j] ? Math.abs(PX!(ST[i].k) - PX!(ST[j].k)) / 2 : 22);
    const hit = (i: number) => [PX!(ST[i].k) - Math.min(22, mid(i, i - 1)), PX!(ST[i].k) + Math.min(22, mid(i, i + 1))];
    ps.innerHTML = `<defs><clipPath id="pc"><rect id="pr" x="0" y="-20" width="${w}" height="${h + 40}" transform-origin="0 0"/></clipPath></defs>`
      + `<polygon points="${PX(0)},${h - 14} ${pts} ${PX(KM)},${h - 14}" fill="#24343a"/>`
      + `<polyline points="${mapped}" fill="none" stroke="#d5e9e6" stroke-width="2"/>`
      + (guessed && `<polyline points="${guessed}" fill="none" stroke="#d5e9e6" stroke-width="2" stroke-dasharray="4 4"/>`)
      + `<polyline points="${mapped}" fill="none" stroke="#ffa552" stroke-width="4" clip-path="url(#pc)"/>`
      + (guessed && `<polyline points="${guessed}" fill="none" stroke="#ffa552" stroke-width="4" stroke-dasharray="4 4" clip-path="url(#pc)"/>`)
      + ST.map((s, i) => [s, i, ...hit(i)] as const).map(([s, i, x0, x1]) => `<g class="stopbtn" tabindex="0" role="button" aria-label="${s.n}, ${fmt(s.e)} metres" data-i="${i + 1}"><rect x="${x0}" y="-6" width="${x1 - x0}" height="${h + 6}" fill="transparent"/><circle cx="${PX!(s.k)}" cy="${PY(s.e)}" r="6" fill="#fff" stroke="#053c44" stroke-width="2"/></g>`).join('')
      + `<circle id="pm" pointer-events="none" r="8" fill="#ffa552" stroke="#fff" stroke-width="2"/>`;
    markProf(prog.k);
  }
  function markProf(k: number) {
    if (!PX) return;
    const r = near(k);
    $('#pr').setAttribute('transform', `scale(${PX(k) / (ps.clientWidth || 600)} 1)`);
    $('#pm').setAttribute('transform', `translate(${PX(k)} ${PY(r[2])})`);
    const top = k >= KM - 0.02, e = top ? D.end : r[2], n = Math.round(prog.s);
    $('#pk').textContent = `${k.toFixed(1)} km`;
    $('#ph').textContent = `${fmt(e)} m`;
    $('#hg').textContent = `+${fmt(Math.max(0, e - RT[0][2]))} m`;
    $('#hp').textContent = `${Math.round((k / KM) * 100)}%`;
    $('#hs').textContent = n < 1 ? 'Start' : `${n} of ${LAST}`;
    $<HTMLButtonElement>('#bprev').disabled = n < 1;
    $<HTMLButtonElement>('#bnext').disabled = n > LAST - 1;
  }

  /* scroll position -> progress along the route */
  const steps = [...document.querySelectorAll<HTMLElement>('.step')];
  function readScroll() {
    const mid = innerHeight / 2;
    let s = 0;
    steps.forEach((el, i) => {
      const r = el.getBoundingClientRect(), c = r.top + r.height / 2;
      if (c <= mid) {
        const n = steps[i + 1]?.getBoundingClientRect();
        s = i + (n ? clamp((mid - c) / (n.top + n.height / 2 - c), 0, 1) : 0);
      }
    });
    goal = s;
    if (calm.matches || !started) { started = true; place(s); } else if (!gliding) { then = performance.now(); gliding = requestAnimationFrame(glide); }
    // a card is clear at its own stop and gone before it reaches the next card or the chart
    if (!calm.matches) steps.forEach((el, i) => {
      const card = el.firstElementChild as HTMLElement, clear = clamp((FADED - Math.abs(s - i)) / (FADED - CLEAR), 0, 1);
      card.style.opacity = clear === 1 ? '' : clear.toFixed(3);
      card.style.pointerEvents = clear < 0.3 ? 'none' : '';
    });
  }

  /* the walker glides after the scroll position, so that a mouse wheel moves it as evenly as a finger does */
  let goal = 0, shown = 0, gliding = 0, then = 0, started = false;
  function place(s: number) {
    const i = Math.floor(s), f = s - i, e = f * f * (3 - 2 * f), ks = [0, ...ST.map((x) => x.k)];
    shown = s;
    prog.s = i + e;
    prog.k = mix(ks[i], ks[Math.min(i + 1, LAST)], e);
    markProf(prog.k);
    G?.poke();
  }
  function glide(now: number) {
    // a frame can carry a time from just before the scroll: never step backwards, or the walker leaves the trail
    const s = mix(goal, shown, Math.exp(-Math.max(0, now - then) / GLIDE)), there = Math.abs(goal - s) < 0.001;
    then = now;
    gliding = there ? 0 : requestAnimationFrame(glide);
    place(there ? goal : s);
  }

  /* phones: which part of the picture the cards and the chart leave open at each stop */
  let rooms: Room[] = [];
  function measure() {
    const head = parseFloat(getComputedStyle($('#gstage')).top) || 0, chart = $('.prof'), top = chart.offsetTop, right = chart.offsetLeft + chart.offsetWidth, screen = steps[1].offsetHeight - head;
    rooms = !compact.matches ? [] : steps.map((el) => {
      const card = el.firstElementChild as HTMLElement;
      if (sideways.matches) return { left: card.getBoundingClientRect().right, right, top: 0, bottom: top };
      return { left: 0, right, top: top + chart.offsetHeight, bottom: screen - card.offsetHeight - parseFloat(getComputedStyle(el).paddingBottom) };
    });
    readScroll(); // turning the phone can bring another card into view
    G?.reframe();
  }
  function room(s: number): Room | null {
    if (!rooms.length) return null;
    const i = clamp(Math.floor(s), 0, LAST), a = rooms[i], b = rooms[Math.min(i + 1, LAST)], f = s - i;
    return { left: mix(a.left, b.left, f), right: a.right, top: mix(a.top, b.top, f), bottom: mix(a.bottom, b.bottom, f) };
  }
  const resized = new ResizeObserver(measure);
  for (const el of [$('.prof'), $('#gstage'), ...steps.map((s) => s.firstElementChild!)]) resized.observe(el);

  /* stepping and autoplay */
  let lastGo = { i: 0, t: -9e9 };
  const at = () => (performance.now() - lastGo.t < 1200 ? lastGo.i : Math.round(prog.s));
  const goStep = (i: number) => {
    stop();
    lastGo = { i, t: performance.now() };
    $('#s' + i).scrollIntoView({ behavior: calm.matches ? 'instant' : 'smooth', block: 'center' });
  };
  ps.addEventListener('click', (e) => { const g = (e.target as Element).closest('[data-i]') as HTMLElement | null; if (g) goStep(+g.dataset.i!); });
  ps.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goStep(+(e.target as HTMLElement).dataset.i!); }
  });
  let playing = 0;
  const play = $('#play'), bplay = $('#bplay'), playText = play.textContent!;
  function stop() {
    if (!playing) return;
    cancelAnimationFrame(playing);
    playing = 0;
    play.textContent = playText;
    bplay.innerHTML = PLAY;
    bplay.setAttribute('aria-label', playText);
  }
  $('#bprev').onclick = () => goStep(Math.max(0, at() - 1));
  $('#bnext').onclick = () => goStep(Math.min(LAST, at() + 1));
  bplay.onclick = play.onclick = () => {
    if (playing) return stop();
    play.textContent = 'Pause';
    bplay.innerHTML = PAUSE;
    bplay.setAttribute('aria-label', 'Pause');
    let y = scrollY, l = performance.now();
    const end = $('#s' + LAST).getBoundingClientRect().top + scrollY - innerHeight / 2 + $('#s' + LAST).offsetHeight / 2;
    const f = (n: number) => {
      y += (n - l) * 0.2;
      l = n;
      scrollTo({ top: y, behavior: 'instant' });
      playing = y < end ? requestAnimationFrame(f) : (stop(), 0);
    };
    playing = requestAnimationFrame(f);
  };
  for (const ev of ['wheel', 'touchstart', 'keydown'])
    addEventListener(ev, (x) => { if (!(x.target as Element).closest?.('#play,#bplay')) stop(); }, { passive: true });

  addEventListener('scroll', () => { readScroll(); G?.poke(); }, { passive: true });
  new ResizeObserver(() => ps.clientWidth && drawProf()).observe(ps);
  drawProf();
  readScroll();

  /* scene settings */
  const settings: Settings = { season: 'summer', weather: 'clear', tod: D.tod };
  document.querySelectorAll<HTMLElement>('.pick').forEach((p) => (p.onclick = (e) => {
    const v = (e.target as HTMLElement).dataset.v;
    if (!v) return;
    (settings as any)[p.dataset.k!] = v;
    p.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    G?.light();
  }));
  // on phones the settings are a sheet over the cards: a tap on the picture, scrolling on, moving the focus away or Escape closes it
  const scene = $<HTMLDetailsElement>('#scene'), SCROLLED = 60;
  let openedAt = 0;
  const leave = (to: EventTarget | null) => { if (compact.matches && to && !scene.contains(to as Node)) scene.open = false; };
  scene.addEventListener('toggle', () => { openedAt = scrollY; $('#walk').classList.toggle('tuning', scene.open); });
  scene.addEventListener('focusout', (e) => leave(e.relatedTarget));
  $('#gstage').addEventListener('click', (e) => leave(e.target));
  addEventListener('scroll', () => { if (scene.open && Math.abs(scrollY - openedAt) > SCROLLED) leave(document.body); }, { passive: true });
  scene.addEventListener('keydown', (e) => { if (e.key === 'Escape') { scene.open = false; scene.querySelector('summary')!.focus(); } });
  let tq = 0;
  $<HTMLInputElement>('#tod').oninput = (e) => {
    const slider = e.target as HTMLInputElement;
    settings.tod = +slider.value;
    const now = `${clock(settings.tod)}, ${partOfDay(settings.tod).toLowerCase()}`;
    $('#tlab').textContent = now;
    slider.setAttribute('aria-valuetext', now);
    cancelAnimationFrame(tq);
    tq = requestAnimationFrame(() => G?.light());
  };

  /* 3D */
  const stage = $('#gstage');
  await openStage(stage, D.model, async ({ createEngine }) => {
    G = createEngine(TERRAIN, BY, settings);
    await G.show('guide', D.model, stage, {
      guide: { route: RT, km: KM, cams: [D.overview, ...ST.map((s) => s.c)], stops: ST, prog, look: D.look, scale: D.scale, guess: D.guess, air: D.air, room },
      tags: ST.map((s, i) => ({ label: s.n, html: `<b>${s.n}<span>${fmt(s.e)} m</span></b>`, km: s.k, i, onClick: () => goStep(i + 1) } as Tag))
        .concat((D.peaks ?? []).map(({ id, show }) => ({ label: BY[id].n, html: `<b>${BY[id].n}<span>${fmt(BY[id].e)} m</span></b>`, la: BY[id].la, lo: BY[id].lo, show }))),
    });
  });
}
