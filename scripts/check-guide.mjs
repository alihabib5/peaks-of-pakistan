// Rules every route guide must meet. Returns a list of problems, empty when the guide is good.
const TEXT = ['title', 'route', 'type', 'ends', 'intro', 'desc', 'time', 'months', 'level', 'town'];
const LISTS = { travel: 4, safety: 3, qa: 3, sources: 2, stops: 4 }; // least number of entries

const TYPES = ['Day hike', 'Drive and walk', 'Base camp trek', 'Longer trek', 'Guided trek', 'Guided climb', 'Walk towards']; // groups on /guides/, see src/lib/guides.ts

export function checkGuide(id, guide, route, peakIds) {
  const bad = [], say = (m) => bad.push(`guide ${id}: ${m}`);
  for (const f of TEXT) if (typeof guide[f] !== 'string' || !guide[f].trim()) say(`missing ${f}`);
  for (const [f, least] of Object.entries(LISTS)) if (!Array.isArray(guide[f]) || guide[f].length < least) say(`needs at least ${least} ${f}`);
  if (!guide.story?.h || !guide.story.p?.length) say('needs a story');
  if (!guide.peaks?.length) say('needs a list of peaks');
  if (typeof guide.summit !== 'boolean') say('summit must be true or false');
  if (bad.length) return bad;
  if (!TYPES.includes(guide.type)) say(`unknown trip type ${guide.type}`);
  if (guide.desc.length > 175) say(`description is ${guide.desc.length} characters; search results cut it at about 160`);

  const pts = route.route, km = pts.at(-1)[3];
  pts.forEach((p, i) => {
    if (p.length !== 4 || !p.every(Number.isFinite)) say(`route point ${i} is not four numbers`);
    if (i && p[3] <= pts[i - 1][3]) say(`route distance does not grow at point ${i}`);
    if (i && Math.abs(p[2] - pts[i - 1][2]) > (p[3] - pts[i - 1][3]) * 1000 * 1.2) say(`impossible slope at ${p[3]} km`);
  });
  if (route.guess != null && !(route.guess > 0 && route.guess < km)) say('estimated part starts outside the route');

  const ks = guide.stops.map((s) => s.k);
  if (ks[0] !== 0) say('first stop is not at the start');
  if (Math.abs(ks.at(-1) - km) > 0.05) say(`last stop is at ${ks.at(-1)} km, the route ends at ${km} km`);
  if (ks.some((k, i) => i && k <= ks[i - 1])) say('stops are out of order');
  for (const s of guide.stops) if (!s.n || !s.t || s.c?.length !== 4) say(`stop at ${s.k} km needs a name, a text and four camera numbers`);
  const turns = [guide.view?.overview, ...guide.stops.map((s) => s.c)].map((c) => c?.[0]);
  if (turns.some((t, i) => i && Math.abs(t - turns[i - 1]) > 180)) say('camera spins more than half a turn between two stops');
  for (const s of guide.sources) if (!/^https:\/\//.test(s.url) || !s.who || !s.what) say(`bad source ${s.url}`);
  for (const [p] of guide.peaks) if (!peakIds.has(p)) say(`unknown peak ${p}`);
  if (!guide.view?.overview || guide.view.overview.length !== 3) say('needs an opening camera');
  if (route.guess != null && !JSON.stringify(guide.qa).includes('dashed')) say('has an estimated part but never explains the dashed line');
  return bad;
}
