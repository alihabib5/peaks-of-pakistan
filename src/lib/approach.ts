// Guides for the peaks that nobody can simply walk up. Build-time only: client scripts must not import this file.
// Trails and stops come from src/data/approaches.json (scripts/approaches.py), travel facts from regions.json, stories from stories.json.
import approaches from '../data/approaches.json';
import regions from '../data/regions.json';
import storiesJson from '../data/stories.json';
import { BY, PEAKS, fmt, nearest, type Peak } from './peaks';
import type { GuideContent, GuideRoute, GuideStop } from './guides';

type Point = [number, number, number, number];
interface WalkStop { k: number; kind: string; name: string; d: number; c: [number, number, number, number] }
interface Walk { region: string; gap: number; stop: 'closed' | 'high' | 'onward' | 'end'; from: string; road: number; route: Point[]; stops: WalkStop[]; view: [number, number, number]; look: [number, number, number]; near?: [string, number] }
interface Closed { why: 'control' | 'afghan' | 'permission' | 'unmapped'; region?: string; km?: number; near?: [string, number] }
interface Region {
  area: string; town: string; months: string; level: string; time: string; start: string; getting: string; best: string; hard: string; permits: string;
  safety: string[]; sources: Source[];
}
export interface Source { what: string; url: string; who: string }

const ALL = approaches as unknown as Record<string, Walk | Closed>;
const REGIONS = regions as Record<string, Region>;
const STORIES = storiesJson as Record<string, { h: string; p: string[]; url: string }>;
const isWalk = (a: Walk | Closed): a is Walk => 'route' in a;
export const WALKS = Object.keys(ALL).filter((id) => isWalk(ALL[id]));

const HILL = 1.5; // km: a path that ends this close to the top of a low hill is a walk to the hill itself
const TOP_RULE = 6500; // m: the national park's climbing permits start here
const isHill = (p: Peak, a: Walk) => a.gap < HILL && p.e < 2500;
/** The walks that stop short of a summit, grouped by area for /guides/, the areas with most walks first. */
export const WALK_AREAS = Object.entries(REGIONS)
  .map(([key, r]) => ({
    area: r.area.replace(/^./, (c) => c.toUpperCase()), months: r.months.replace(/^(The|Summer|Mid)/, (w) => w.toLowerCase()),
    ids: WALKS.filter((id) => (ALL[id] as Walk).region === key && !isHill(BY[id], ALL[id] as Walk)),
  }))
  .filter((g) => g.ids.length)
  .sort((a, b) => b.ids.length - a.ids.length);

const steps = (n: number, one: string) => `${fmt(n)} ${one}`;
const upTo = (n: number) => fmt(Math.round(n / 10) * 10);

// What is known about places many of these trails share.
const PLACES: Record<string, string> = {
  Concordia: 'Two great glaciers meet here. On a clear day K2 fills the view to the north.',
  Paiju: 'The last camp before the ice, where the national park advises a rest day.',
  Khoburtse: 'A camp beside the Baltoro Glacier, facing the granite walls of the Trango group.',
  Urdokas: 'A grassy shelf above the glacier, facing the Trango Towers.',
  'Goro II': 'A cold camp on the glacier itself, on rubble with ice underneath.',
  'Broad Peak base camp': 'Tents on the rubble of the Godwin-Austen Glacier, right below Broad Peak.',
  'Beyal camp': 'A summer meadow with a few huts, on the path between Fairy Meadows and Nanga Parbat base camp.',
  'Eagle’s Nest': 'The viewpoint above Hunza where people come for sunrise and sunset. A road reaches it.',
};

function stopText(a: Walk, p: Peak, s: WalkStop, i: number): Pick<GuideStop, 'n' | 't'> {
  const km = a.route.at(-1)![3], at = heightAt(a.route, s.k), left = `The top of ${p.n} is ${s.d} km away in a straight line.`;
  if (s.kind === 'start') return { n: a.from || 'Start', t: `${REGIONS[a.region].start} The line here follows ${km.toFixed(1)} km of mapped path.` };
  if (s.kind === 'end') {
    const below = Math.max(0, p.e - at);
    return isHill(p, a)
      ? { n: 'The closest point', t: `This is as near as our line comes: ${s.d} km from the highest point and about ${upTo(below)} m below it. ${STOP[a.stop]}` }
      : { n: END[p.id]?.[0] ?? 'The closest point', t: `${END[p.id]?.[1] ?? ''}The summit is ${s.d} km away in a straight line and about ${upTo(below)} m higher. ${STOP[a.stop]} The summit itself is for climbers.` };
  }
  if (s.kind === 'steep') {
    const [up, over] = s.name.split('|');
    return { n: 'The steepest part', t: `About ${up} m of climbing in the next ${+over === 1 ? 'kilometre' : `${over} km`}. Go slowly and keep your breath. ${left}` };
  }
  if (s.name) return { n: s.name, t: `${PLACES[s.name] ?? KINDS[s.kind] ?? 'A place named on the open map.'} ${left}` };
  return { n: `${s.k.toFixed(1)} km in`, t: `${i === 1 ? 'You are on your way.' : 'Well into the walk.'} You stand at about ${upTo(at)} m. ${left}` };
}
const KINDS: Record<string, string> = {
  camp_site: 'A camp marked on the open map.', alpine_hut: 'A hut marked on the open map.', village: 'A village on the way.', hamlet: 'A small settlement on the way.',
  town: 'A town on the way.', saddle: 'A pass on the way.', viewpoint: 'A viewpoint marked on the open map.', locality: 'A place named on the open map.',
};
// Why the line stops where it does.
const STOP: Record<Walk['stop'], string> = {
  end: 'The mapped path ends here.',
  onward: 'The mapped path goes on, but it comes no nearer to this peak.',
  high: 'Mapped lines do go nearer, but over high ice, so we end ours here.',
  closed: 'Beyond this the land is too close to a military line, so we end ours here.',
};
const END: Record<string, [string, string]> = {
  'malika-parbat': ['Beside Ansoo Lake', 'The path reaches the edge of Ansoo Lake, the “teardrop” lake. '],
};

const heightAt = (route: Point[], k: number) => route.reduce((a, r) => (Math.abs(r[3] - k) < Math.abs(a[3] - k) ? r : a))[2];

/** The story of a peak. Peaks without an article get the facts we can measure. */
export function storyOf(id: string): { h: string; p: string[]; source?: Source } {
  const s = STORIES[id], p = BY[id];
  if (s) return { h: s.h, p: s.p, source: { what: 'The story', url: s.url, who: 'Wikipedia' } };
  const rank = PEAKS.filter((q) => q.e > p.e).length + 1, [{ peak: next, km }] = nearest(p, 1);
  return {
    h: 'A peak few people write about',
    p: [
      `We found no reliable article about ${p.n}, so we only say what can be measured.`,
      `It is number ${rank} by height of the ${PEAKS.length} mountains on this site. Its nearest neighbour here is ${next.n}, ${fmt(next.e)} m, ${km < 10 ? km.toFixed(1) : fmt(km)} km away. If you know its story, please tell us.`,
    ],
  };
}

const ADVICE: Source = { what: 'Travel advice', url: 'https://www.gov.uk/foreign-travel-advice/pakistan/regional-risks', who: 'UK government' };
const ZONES: Source = { what: 'Closed trekking zones', url: 'https://brecorder.com/news/amp/3408874', who: 'Business Recorder' };
const RULES: Source = { what: 'Trekking rules', url: 'https://saltorosummits.com/trekking-rules-and-regulations-in-pakistan/', who: 'Saltoro Summits' };
const QUETTA: Source = { what: 'Permission and escorts', url: 'https://en.wikivoyage.org/wiki/Quetta', who: 'Wikivoyage' };

/** For a peak without a walk: why there is none, what a visitor can do, and where that comes from. Null when there is a guide. */
export function accessOf(id: string): { h: string; p: string[]; plan: { h: string; t: string }[]; sources: Source[] } | null {
  const a = ALL[id], p = BY[id];
  if (!a || isWalk(a)) return null;
  const r = a.region ? REGIONS[a.region] : undefined;
  const village = a.near ? ` The nearest village on the open map is ${a.near[0]}, about ${a.near[1]} km away in a straight line.` : '';
  if (a.why === 'control') return {
    h: 'No walk here: a military area',
    p: [`${p.n} is ${a.km! < 2 ? 'on or beside' : `about ${a.km} km from`} the line where Pakistani and Indian forces face each other${a.km! >= 16 ? ', and is reached through that area' : ''}. Trekking rules close the land near it, and the UK government advises against all travel within 16 km of the Line of Control.`,
      `Some climbing teams get special permission for peaks in this area. For everyone else, the 3D model above is the best way to see it.${village}`],
    plan: [], sources: [ADVICE, ZONES],
  };
  if (a.why === 'afghan') return {
    h: 'No walk here: a border zone',
    p: [`${p.n} is ${a.km! < 2 ? 'on or beside' : `about ${a.km} km from`} the border with Afghanistan. Published trekking rules close the land within 48 km of it.${a.km! <= 16 ? ' The UK government advises against all travel within 16 km of it.' : ''}`,
      `Some trips inside this zone do run with written permission, but we will not draw a path here that you may not be allowed to follow.${village}`],
    plan: [], sources: [...(a.km! <= 16 ? [ADVICE] : []), ZONES, RULES],
  };
  if (a.why === 'permission') return {
    h: 'No walk here: permission and safety come first',
    p: [`${p.n} stands in or on the edge of Balochistan. Travel guides say foreign visitors need permission and an armed escort there, and may not explore on foot. The UK government advises against all travel to the province.`,
      `Local people do visit some of these hills. If you live in Pakistan, ask the police or the district office first, and go with people from the area.${village}`],
    plan: [], sources: [ADVICE, QUETTA],
  };
  return {
    h: 'No mapped path yet',
    p: [`We looked for a path towards ${p.n} on the open map. Inside the area of our 3D model of this peak we found none that would help you: nothing at all, or only pieces that are too short, too far away or too high on the ice. We do not draw trails we cannot check.${village}`,
      ...(p.e > 5500 ? ['The summit is for experienced climbers with a guide, ropes and a plan for bad weather.'] : [])],
    plan: r ? [{ h: 'Getting to the area', t: r.getting }, { h: 'Best time', t: r.best }, { h: 'Permits', t: r.permits }] : [],
    sources: r ? r.sources : [],
  };
}

const walkOf = (id: string) => ALL[id] as Walk;
export const walkRoute = (id: string): GuideRoute => ({ route: walkOf(id).route });

function questions(p: Peak, a: Walk): GuideContent['qa'] {
  const end = a.route.at(-1)![2], hill = isHill(p, a);
  return [
    { q: 'Does this walk reach the summit?', a: hill
      ? `Almost. Our line stops ${a.gap} km from the highest point.`
      : `No. It ends at ${fmt(end)} m, ${a.gap} km from the summit in a straight line. ${STOP[a.stop]}` },
    ...(hill ? [] : [{ q: `Can I climb ${p.n}?`, a: `Only as part of an experienced climbing team.${p.e >= TOP_RULE ? ' It is over 6,500 m, so a climbing permit is needed as well.' : ' Ask a licensed operator which permission you need.'}` }]),
    { q: 'Is this the only way to go?', a: 'It is the closest we could draw from paths on the open map. Local guides may know others.' },
    { q: 'Can I follow this line on my phone?', a: 'No. It is here to show you the ground. Paths move after floods, rockfall and snow, so walk with someone who has been there this year.' },
  ];
}

/** The full guide page for a walk towards a peak. */
export function walkContent(id: string): GuideContent {
  const p = BY[id], a = walkOf(id), r = REGIONS[a.region], story = storyOf(id), hill = isHill(p, a);
  const km = a.route.at(-1)![3], start = a.route[0][2], end = a.route.at(-1)![2];
  const from = a.from || r.area.replace(/^the /, 'The ');
  const stops = a.stops.map((s, i) => ({ k: s.k, c: s.c, ...stopText(a, p, s, i) }));
  return {
    title: hill ? p.n : `Towards ${p.n}`,
    route: hill ? `${from} to just below the top` : `${from}: ${steps(start, 'm')} to ${steps(end, 'm')}`,
    type: hill ? 'Day hike' : 'Walk towards',
    model: id, track: a.road > .6, summit: false, ends: hill || !END[id] ? 'Closest point' : END[id][0],
    how: `${km.toFixed(1)} km one way${a.road > .6 ? ', mostly on a road or track' : ''}`,
    intro: hill
      ? `A short way up on a road or track, to within ${a.gap} km of the top at ${fmt(p.e)} m.`
      : `Follow a mapped path to the point closest to the mountain, at ${fmt(end)} m. The summit, ${fmt(p.e)} m, is ${a.gap} km further and is for climbers.`,
    desc: `Walk ${km.toFixed(1)} km ${hill ? 'up' : 'towards'} ${p.n} (${fmt(p.e)} m) in 3D on a real mapped path, from ${fmt(start)} m to ${fmt(end)} m, with season, access and safety.`,
    time: r.time, months: r.months, level: r.level, town: r.town,
    view: { overview: a.view, look: a.look },
    peaks: [[id, 0, stops.length]],
    stops, story: { h: story.h, p: story.p },
    travel: [{ h: 'Getting there', t: r.getting }, { h: 'Best time', t: r.best }, { h: 'How hard it is', t: r.hard }, { h: 'Permits', t: r.permits }],
    safety: r.safety, qa: questions(p, a),
    sources: [...(story.source ? [story.source] : []), ...r.sources],
  };
}
