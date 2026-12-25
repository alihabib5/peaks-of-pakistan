// Tours from the air for the peaks without a walk. Build-time only: client scripts must not import this file.
// Flights and measurements come from src/data/tours.json (scripts/tours.py).
import toursJson from '../data/tours.json';
import { BY, PEAKS, TERRAIN, fmt, nearest, type Peak } from './peaks';

type Point = [number, number, number, number];
interface TourStop { k: number; kind: 'start' | 'steep' | 'half' | 'top' | 'far'; d?: number; drop?: number; up?: number; deg?: number; c: [number, number, number, number] }
interface Tour { turn: number; top: number; over: number; // over: how far the ground on the flight rises above the top
  view: [number, number, number]; look: [number, number, number]; route: Point[]; stops: TourStop[] }
export const TOURS = toursJson as unknown as Record<string, Tour>;

const NEARBY = 60; // km
const LEVEL = 30; // m: a smaller difference counts as the same height
const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** The name of a direction given in degrees clockwise from north. */
export const wind = (turn: number) => WINDS[Math.round((((turn % 360) + 360) % 360) / 45) % 8];
const bearing = (a: Peak, b: Peak) => (Math.atan2((b.lo - a.lo) * Math.cos((a.la * Math.PI) / 180), b.la - a.la) * 180) / Math.PI;
const tens = (n: number) => fmt(Math.round(n / 10) * 10);
const far = (km: number) => (km < 10 ? km.toFixed(1) : fmt(km));
const heightAt = (route: Point[], k: number) => route.reduce((a, r) => (Math.abs(r[3] - k) < Math.abs(a[3] - k) ? r : a))[2];
/** True when the terrain does not match the listed height, so we may not be looking at the named mountain. */
const unsure = (id: string) => TERRAIN[id]?.ok === false;

function text(p: Peak, t: Tour, s: TourStop): { n: string; t: string } {
  const top = unsure(p.id) ? 'the highest point here' : 'the top';
  if (s.kind === 'start') return { n: 'Low ground', t: `The flight starts ${wind(t.turn)} of ${top}, ${s.d} km away in a straight line and about ${tens(s.drop!)} m below it.` };
  if (s.kind === 'steep') return { n: 'The steepest kilometre', t: `On the way up, the ground rises fastest here: about ${tens(s.up!)} m in one kilometre. That is an average slope of about ${s.deg} degrees.` };
  if (s.kind === 'half') return { n: 'Halfway up', t: 'The ground below is now halfway between the start and the top.' };
  if (s.kind === 'far') return { n: `The ${wind(t.turn + 180)} side`, t: `${s.d} km past ${top}, the ground is ${Math.abs(s.drop!) <= LEVEL ? 'about as high' : `about ${tens(Math.abs(s.drop!))} m ${s.drop! > 0 ? 'lower' : 'higher'}`}. Look back to see the other side.` };
  const near = nearest(p, 3).filter(({ km }) => km < NEARBY).map(({ peak, km }) => `${peak.n}, ${far(km)} km to the ${wind(bearing(p, peak))}`);
  return {
    n: unsure(p.id) ? 'The highest point here' : p.n,
    t: `${unsure(p.id) ? `${p.n} is listed at ${fmt(p.e)} m, so this may not be its summit. ` : ''}${t.over > LEVEL ? `The ground right beside it is higher, up to ${fmt(t.top + t.over)} m on this flight. ` : ''}${near.length ? `Nearest peaks on this site: ${near.join('; ')}.` : `No other peak on this site is within ${NEARBY} km.`}`,
  };
}

/** Everything the tour page shows about one flight. */
export function tourOf(id: string) {
  const p = BY[id], t = TOURS[id], km = t.route.at(-1)![3], sure = !unsure(id), top = sure ? p.e : t.top;
  const stops = t.stops.map((s) => ({ k: s.k, c: s.c, e: s.kind === 'top' ? top : heightAt(t.route, s.k), ...text(p, t, s) }));
  const [w, so, ea, no] = TERRAIN[id].b;
  const inView = nearest(p, 6).map(({ peak }) => peak).filter((q) => q.la > so && q.la < no && q.lo > w && q.lo < ea && !unsure(q.id));
  return {
    km, stops, route: t.route, end: t.route.at(-1)![2],
    sure,
    intro: `${sure
      ? `Fly over ${p.n} in 3D: up from low ground, over the top and past the other side.`
      : `Fly over the listed position of ${p.n} in 3D. The highest point here is ${fmt(top)} m, not the listed ${fmt(p.e)} m, so the mountain’s position or height is not confirmed.`} This is a view from the air, not a path you can walk.`,
    desc: sure
      ? `Fly ${km.toFixed(1)} km over ${p.n} (${fmt(p.e)} m) in 3D, with ${stops.length} stops and measured heights. See its story and why we show no walk here.`
      : `Fly ${km.toFixed(1)} km over the listed position of ${p.n} in 3D. Its height, ${fmt(p.e)} m, or its position is not confirmed yet. See why we show no walk here.`,
    view: { overview: t.view, look: t.look },
    // the peak's own stop has a label too, which takes over when the flight gets near
    labels: [...(!sure ? [] : [{ id, show: [0, t.stops.findIndex((s) => s.kind === 'top') - 0.6] as [number, number] }]),
      ...inView.slice(0, 3).map((q) => ({ id: q.id, show: [0, stops.length] as [number, number] }))],
  };
}

const GROUP = (p: Peak) => (p.g === 'South and west' ? p.g : !p.s || p.s === p.g || p.s === 'Himalayas' ? (p.g === 'Karakoram' ? 'Elsewhere in the Karakoram' : p.g) : p.s);
/** The tours grouped by range for /guides/, the ranges with most tours first. */
export const TOUR_AREAS = Object.entries(Object.groupBy(PEAKS.filter((p) => TOURS[p.id]), GROUP))
  .map(([area, list]) => ({ area, list: [...list!].sort((a, b) => b.e - a.e) }))
  .sort((a, b) => b.list.length - a.list.length);
