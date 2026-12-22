// A/B test events. The variant is set on <html data-ur> by the inline script in Base.astro.
// Events go to window.dataLayer (picked up by Google Tag Manager or GA4 if added later) and,
// when PUBLIC_AB_ENDPOINT is set at build time, to that address with navigator.sendBeacon.
// No personal data is sent: a random visitor id, the variant, the page and what was clicked.
import { URDU_FONT_TEST } from '../data/ab';

const ENDPOINT = import.meta.env.PUBLIC_AB_ENDPOINT as string | undefined;
const variant = document.documentElement.dataset.ur === 'b' ? 'b' : 'a';
const optedOut = (navigator as any).globalPrivacyControl === true || navigator.doNotTrack === '1';
// Only record events while the test is running (URDU_FONT_MODE = 'test'); a ?ur= preview is not counted.
const testing = document.documentElement.dataset.abtest === 'on';

function visitorId() {
  try {
    let id = localStorage.getItem('ab_vid');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('ab_vid', id); }
    return id;
  } catch { return 'anon'; }
}
const vid = testing ? visitorId() : '';

export function track(event: string, data: Record<string, string | number> = {}) {
  if (!testing) return;
  const ev = { event, test: URDU_FONT_TEST, variant, page: location.pathname, vid, ...data };
  const w = window as any;
  (w.dataLayer ||= []).push(ev);
  if (ENDPOINT && !optedOut) navigator.sendBeacon(ENDPOINT, JSON.stringify(ev));
}

// Exposure: only pages where the two variants actually differ count toward the test.
const exposed = !!document.querySelector('.ur[data-fit]');
if (exposed) track('ab_exposure');

// Clicks on the actions we compare.
document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-track]');
  if (el) track('ab_click', { target: el.dataset.track!, id: el.dataset.id ?? '' });
}, { capture: true });

// Scroll depth, once per threshold.
const marks = [50, 90];
addEventListener('scroll', () => {
  const depth = ((scrollY + innerHeight) / document.documentElement.scrollHeight) * 100;
  while (marks.length && depth >= marks[0]) track('ab_scroll', { depth: marks.shift()! });
}, { passive: true });

// Time the page was visible, sent when the visitor leaves.
let shown = document.visibilityState === 'visible' ? performance.now() : 0, total = 0, sent = false;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') shown = performance.now();
  else if (shown) { total += performance.now() - shown; shown = 0; }
});
addEventListener('pagehide', () => {
  if (sent || !exposed) return;
  sent = true;
  if (shown) total += performance.now() - shown;
  track('ab_engaged', { seconds: Math.round(total / 1000) });
});
