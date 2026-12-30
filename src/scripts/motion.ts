// Sections, cards and lists rise into view the first time they are reached.
// The page is complete without this: an element is hidden here only while it is still below the screen.
const RISING = [
  '#feat .ur-k', '#feat h2', '#feat>.wrap>p', '.fcard', '.gh', '.gcard', '.areas>div',
  '.facts dl>div', '.story h2', '.story p', '.body>div:not(.full)', '.body>.full>:is(h2,p,ul)', '.plan>div', '.stops li', '.more h2',
].join(',');
const STEP = 60, MOST = 5; // ms between neighbours that arrive together, and how many wait their turn

export function initMotion() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rise = (el: HTMLElement, i: number) => {
    io.unobserve(el);
    if (!el.classList.replace('wait', 'rise')) return;
    el.style.animationDelay = `${Math.min(i, MOST) * STEP}ms`;
    el.addEventListener('animationend', (e) => {
      if (e.target !== el) return; // from something inside it
      el.classList.remove('rise');
      el.style.animationDelay = '';
    });
  };
  // cards in a row that is swiped sideways arrive together with the first one
  const together = (el: HTMLElement) => {
    const row = el.parentElement!;
    return row.scrollWidth > row.clientWidth + 1 ? [...row.querySelectorAll<HTMLElement>(':scope>.wait')] : [el];
  };
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).flatMap((e) => together(e.target as HTMLElement)).forEach(rise);
  }, { rootMargin: '100000px 0px -6% 0px' }); // whatever a jump has passed counts as seen
  // measure them all before hiding any: taking turns would make the browser restyle the page for each one
  const below = [...document.querySelectorAll<HTMLElement>(RISING)].filter((el) => el.getBoundingClientRect().top >= innerHeight);
  for (const el of below) {
    el.classList.add('wait');
    io.observe(el);
  }
}
