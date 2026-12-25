// Directory: filter the server-rendered list, and keep the map (when the page has one) in step.
import { initMap } from './map';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9\u0600-\u06ff]/g, '').replace('terich', 'tirich');

export function initDirectory() {
  const root = document.getElementById('dir');
  if (!root) return;
  const el = root.querySelector<HTMLElement>('.pmap');
  const map = el && initMap(el);
  const items = [...root.querySelectorAll<HTMLLIElement>('#list li')];
  const count = root.querySelector('#count')!, list = root.querySelector('#list') as HTMLElement;
  const q = root.querySelector('#q') as HTMLInputElement, rg = root.querySelector('#rg') as HTMLSelectElement, ht = root.querySelector('#ht') as HTMLSelectElement;

  if (map) {
    list.onpointerover = (e) => { if (e.pointerType === 'mouse') map.hot((e.target as HTMLElement).closest('a')?.dataset.id); };
    list.onpointerleave = () => map.hot();
    list.addEventListener('focusin', (e) => map.hot((e.target as HTMLElement).dataset.id));
    list.addEventListener('focusout', () => map.hot());
  }

  function filter() {
    const s = norm(q.value), g = rg.value, [a, b] = ht.value.split('-').map(Number);
    const shown = new Set<string>();
    for (const li of items) {
      const e = +li.dataset.e!, on = (!s || li.dataset.n!.includes(s)) && (!g || li.dataset.g === g) && e >= a && e <= b;
      li.hidden = !on;
      if (on) shown.add(li.dataset.id!);
    }
    const all = shown.size === items.length;
    map?.only(all ? null : shown);
    map?.fit(all ? undefined : shown);
    count.textContent = shown.size ? `${shown.size} of ${items.length} peaks` : 'No peak matches. Try another spelling or range.';
  }
  for (const f of [q, rg, ht]) f.addEventListener('input', filter);
  if (q.value || rg.value || ht.selectedIndex) filter(); // the browser restored an earlier search
}
