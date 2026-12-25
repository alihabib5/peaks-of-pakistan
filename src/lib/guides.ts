// Everything the guide pages know about each route guide. Build-time only: client scripts must not import this file.
import { BY, WRITTEN, fmt } from './peaks';
import * as makra from '../data/makra';
import * as k2 from '../data/k2';
import { WALKS, walkContent, walkRoute } from './approach';

export interface GuideStop { k: number; n: string; t: string; c: [number, number, number, number] }
export interface GuideContent {
  title: string;
  route: string;
  type: string; // trip type, as grouped on /guides/
  model?: string; // terrain model, when it is not `<id>-trek`
  track?: boolean; // true when most of the way is a road or jeep track
  summit: boolean; // true when the route ends on the peak's summit
  ends: string;
  how?: string; // how the distance splits between road and walking
  intro: string;
  desc: string;
  time: string;
  months: string;
  level: string;
  town: string;
  view: { overview: [number, number, number]; look?: [number, number, number]; scale?: number };
  peaks: [id: string, from: number, to: number][]; // peak labels, shown between two stops
  stops: GuideStop[];
  story: { h: string; p: string[] };
  travel: { h: string; t: string }[];
  safety: string[];
  qa: { q: string; a: string }[];
  sources: { what: string; url: string; who: string }[];
}
export interface GuideRoute { route: [number, number, number, number][]; guess?: number }

const byId = <T>(files: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(files).map(([f, v]) => [f.split('/').at(-1)!.replace('.json', ''), v as T]));
export const CONTENT: Record<string, GuideContent> = {
  ...byId<GuideContent>(import.meta.glob('../data/guides/*.json', { eager: true, import: 'default' })),
  ...Object.fromEntries(WALKS.map((id) => [id, walkContent(id)])),
};
export const ROUTES: Record<string, GuideRoute> = {
  ...byId<GuideRoute>(import.meta.glob('../data/routes/*.json', { eager: true, import: 'default' })),
  ...Object.fromEntries(WALKS.map((id) => [id, walkRoute(id)])),
};

export interface GuideCard { id: string; title: string; route: string; type: string; time: string; months: string; level: string; far: string }
const card = (id: string, g: GuideContent): GuideCard =>
  ({ id, title: g.title, route: g.route, type: g.type, time: g.time, months: g.months, level: g.level, far: g.how ?? `${ROUTES[id].route.at(-1)![3].toFixed(1)} km one way` });

export const CARDS: GuideCard[] = [
  { id: 'k2', title: 'K2 base camp', route: 'Askole to Concordia and base camp', type: 'Base camp trek', time: '14 to 16 days', months: 'July and August', level: 'Very hard', far: `${fmt(k2.KM)} km one way` },
  { id: 'makra', title: 'Makra Peak', route: 'Shogran to the summit', type: 'Day hike', time: 'A full day', months: 'May to September', level: 'Moderate', far: `${makra.KM.toFixed(1)} km one way` },
  ...Object.entries(CONTENT).map(([id, g]) => card(id, g)),
];
export const CARD_BY = Object.fromEntries(CARDS.map((c) => [c.id, c]));

// Trip types in the order /guides/ shows them, easiest first.
export const TYPES: [type: string, heading: string, line: string][] = [
  ['Day hike', 'Day trips', 'Up and down in a day, no climbing skills needed.'],
  ['Base camp trek', 'Base camp treks', 'Walk to the foot of a giant.'],
  ['Longer trek', 'Longer treks', 'Several days, with camps on the way to a summit.'],
  ['Guided trek', 'Guided trips', 'Remote or high. Go with people who know the mountain.'],
  ['Walk towards', 'Walks towards the big peaks', 'Follow a mapped path to the point closest to the mountain. The summits beyond are for climbers.'],
];
const SAME: Record<string, string> = { 'Guided climb': 'Guided trek', 'Drive and walk': 'Day hike' };
export const groupOf = (type: string) => SAME[type] ?? type;

// Three guides to read next: the same kind of trip first, then the closest mountains. A peak without a walk gets the closest full guides.
export const moreGuides = (id: string, n = 3) => {
  const me: GuideCard | undefined = CARD_BY[id], far = (c: GuideCard) => Math.hypot(BY[c.id].la - BY[id].la, BY[c.id].lo - BY[id].lo);
  const rank = (c: GuideCard) => ((me ? groupOf(c.type) === groupOf(me.type) : WRITTEN.has(c.id)) ? 0 : 100) + far(c);
  return CARDS.filter((c) => c.id !== id).sort((a, b) => rank(a) - rank(b)).slice(0, n);
};
