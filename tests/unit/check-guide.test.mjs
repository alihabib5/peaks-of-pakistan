import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkGuide } from '../../scripts/check-guide.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../../src/data/${f}`, import.meta.url), 'utf8'));
const peakIds = new Set(read('peaks.json').map((p) => p.id));
const guide = () => read('guides/tilla-jogian.json'), route = () => read('routes/tilla-jogian.json');
const problems = (g, r = route()) => checkGuide('tilla-jogian', g, r, peakIds).join('\n');

test('every published guide passes', () => {
  for (const f of readdirSync(new URL('../../src/data/guides', import.meta.url)))
    assert.deepEqual(checkGuide(f, read(`guides/${f}`), read(`routes/${f}`), peakIds), []);
});
test('reports a missing text and too few sources', () => {
  assert.match(problems({ ...guide(), intro: ' ', sources: [] }), /missing intro[\s\S]*at least 2 sources/);
});
test('reports stops out of order', () => {
  const g = guide(), [a, b, c, ...rest] = g.stops;
  assert.match(problems({ ...g, stops: [a, c, b, ...rest] }), /out of order/);
});
test('reports a last stop that is not at the end of the route', () => {
  const g = guide();
  assert.match(problems({ ...g, stops: g.stops.slice(0, -1) }), /route ends at/);
});
test('reports an estimated part that is never explained', () => {
  const g = guide();
  assert.match(problems({ ...g, qa: g.qa.map((x) => ({ q: 'Q', a: 'A' })) }), /dashed line/);
});
test('reports a broken route', () => {
  const r = route();
  assert.match(problems(guide(), { ...r, route: r.route.map((p, i) => (i === 5 ? [p[0], p[1], 9000, p[3]] : p)) }), /impossible slope/);
  assert.match(problems(guide(), { ...r, guess: 99 }), /outside the route/);
});
test('reports an insecure source and an unknown peak', () => {
  const g = guide();
  assert.match(problems({ ...g, sources: [{ ...g.sources[0], url: 'http://x' }, g.sources[1]] }), /bad source/);
  assert.match(problems({ ...g, peaks: [['nowhere', 0, 1]] }), /unknown peak/);
});
test('reports a camera that spins the long way round', () => {
  const g = guide();
  assert.match(problems({ ...g, stops: g.stops.map((s, i) => (i === 1 ? { ...s, c: [s.c[0] + 360, ...s.c.slice(1)] } : s)) }), /spins more than half a turn/);
});
test('reports an unknown trip type, which would hide the guide from the list', () => {
  assert.match(problems({ ...guide(), type: 'Day hikes' }), /unknown trip type/);
});
test('reports a missing story or peak list instead of crashing', () => {
  const { story, peaks, ...rest } = guide();
  assert.match(problems(rest), /needs a story[\s\S]*needs a list of peaks/);
});
