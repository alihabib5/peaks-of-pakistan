// Directory: filter the server-rendered list and map, show a tooltip on hover.
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9\u0600-\u06ff]/g, '').replace('terich', 'tirich');

export function initDirectory() {
  const root = document.getElementById('dir');
  if (!root) return;
  const svg = root.querySelector('#map svg') as SVGSVGElement;
  const map = root.querySelector('#map') as HTMLElement;
  const tip = root.querySelector('.tip') as HTMLElement;
  const dots = [...svg.querySelectorAll<SVGCircleElement>('.dot')];
  const items = [...root.querySelectorAll<HTMLLIElement>('#list li')];
  const count = root.querySelector('#count')!;
  const q = root.querySelector('#q') as HTMLInputElement, rg = root.querySelector('#rg') as HTMLSelectElement, ht = root.querySelector('#ht') as HTMLSelectElement;
  const CW = +root.dataset.cw!, CH = +root.dataset.ch!;
  const Z: Record<string, number[]> = { all: [0, 0, CW, CH], north: [1190, 20, 800, (800 / CW) * CH] };
  const names = Object.fromEntries(items.map((li) => {
    const a = li.querySelector('a')!;
    return [li.dataset.id, `${a.dataset.name}, ${a.querySelector('em')!.textContent}`];
  }));
  const hrefs = Object.fromEntries(items.map((li) => [li.dataset.id, li.querySelector('a')!.getAttribute('href')]));

  function zoom(k: string) {
    svg.setAttribute('viewBox', Z[k].join(' '));
    const u = Z[k][2] / 100;
    dots.forEach((d) => { d.setAttribute('r', String(u * (d.classList.contains('has') ? 1.1 : 0.48))); d.setAttribute('stroke-width', String(u * 0.3)); });
    root!.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.z === k)));
  }
  (root.querySelector('.seg') as HTMLElement).onclick = (e) => { const z = (e.target as HTMLElement).dataset.z; if (z) zoom(z); };
  zoom('all');

  function hot(id?: string) {
    dots.forEach((d) => d.classList.toggle('hot', d.dataset.id === id));
    const d = id && dots.find((x) => x.dataset.id === id);
    if (!d || d.classList.contains('off')) { tip.style.display = 'none'; return; }
    const r = d.getBoundingClientRect(), m = map.getBoundingClientRect(), x = r.left - m.left;
    if (x < 0 || x > m.width || r.top < m.top || r.top > m.bottom) { tip.style.display = 'none'; return; }
    tip.textContent = names[id];
    tip.style.display = 'block';
    tip.style.transform = `translate(${clamp(x - tip.offsetWidth / 2, 6, m.width - tip.offsetWidth - 6)}px,${Math.max(6, r.top - m.top - 36)}px)`;
  }
  svg.onpointerover = (e) => hot((e.target as SVGElement).dataset?.id);
  svg.onpointerleave = () => hot();
  svg.onclick = (e) => { const id = (e.target as SVGElement).dataset?.id; if (id && hrefs[id]) location.href = hrefs[id]; };
  const list = root.querySelector('#list') as HTMLElement;
  list.onpointerover = (e) => hot((e.target as HTMLElement).closest('a')?.dataset.id);
  list.addEventListener('focusin', (e) => hot((e.target as HTMLElement).dataset.id));

  function filter() {
    const s = norm(q.value), g = rg.value, [a, b] = ht.value.split('-').map(Number);
    let n = 0;
    const shown = new Set<string>();
    for (const li of items) {
      const e = +li.dataset.e!, on = (!s || li.dataset.n!.includes(s)) && (!g || li.dataset.g === g) && e >= a && e <= b;
      li.hidden = !on;
      if (on) { n++; shown.add(li.dataset.id!); }
    }
    dots.forEach((d) => d.classList.toggle('off', !shown.has(d.dataset.id!)));
    count.textContent = n ? `${n} of ${items.length} peaks` : 'No peak matches. Try another spelling or range.';
  }
  for (const el of [q, rg, ht]) el.addEventListener('input', filter);
  filter();
}
