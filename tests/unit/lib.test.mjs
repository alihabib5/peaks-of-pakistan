// Unit tests for the shared helpers. Vite loads them, because they import JSON and content files.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { checkGuide } from '../../scripts/check-guide.mjs';

const APPROACHES = JSON.parse(readFileSync('src/data/approaches.json', 'utf8'));
let vite, peaks, guides, site, approach;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  [peaks, guides, site, approach] = await Promise.all(['peaks', 'guides', 'site', 'approach'].map((f) => vite.ssrLoadModule(`/src/lib/${f}.ts`)));
});
after(() => vite.close());

test('fmt groups thousands', () => {
  assert.equal(peaks.fmt(8611), '8,611');
  assert.equal(peaks.fmt(975), '975');
});

test('peakUrl accepts a peak or its id', () => {
  assert.equal(peaks.peakUrl('k2'), peaks.peakUrl(peaks.BY.k2));
  assert.match(peaks.peakUrl('k2'), /^\/.+\/$/);
});

test('distKm gives real distances', () => {
  const { k2, nanga } = peaks.BY;
  assert.equal(peaks.distKm(k2, k2), 0);
  const d = peaks.distKm(k2, nanga);
  assert.ok(d > 180 && d < 195, `K2 to Nanga Parbat is about 187 km, got ${d}`);
});

test('nearest lists other peaks, closest first', () => {
  const near = peaks.nearest(peaks.BY.k2, 4).map((x) => x.peak);
  assert.equal(near.length, 4);
  assert.ok(near.every((p) => p.id !== 'k2'));
  const d = near.map((p) => peaks.distKm(peaks.BY.k2, p));
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
});

test('every peak has a unique id, a name, a height and a terrain model', () => {
  assert.equal(new Set(peaks.PEAKS.map((p) => p.id)).size, peaks.PEAKS.length);
  for (const p of peaks.PEAKS) assert.ok(p.n && p.e > 0 && peaks.TERRAIN[p.id], p.id);
});

test('there is one card for every route guide', () => {
  assert.deepEqual(guides.CARDS.map((c) => c.id).sort(), [...peaks.GUIDES].sort());
});

test('moreGuides suggests three different guides, never the one you are on', () => {
  for (const { id } of guides.CARDS) {
    const more = guides.moreGuides(id).map((c) => c.id);
    assert.equal(new Set(more).size, 3, id);
    assert.ok(!more.includes(id), id);
  }
});

test('pageTitle adds the site name only when it fits', () => {
  assert.equal(site.pageTitle('Makra Peak'), 'Makra Peak | Peaks of Pakistan');
  assert.equal(site.pageTitle('Peaks of Pakistan in 3D'), 'Peaks of Pakistan in 3D');
  const long = 'A title that already takes up all the room there is in a result';
  assert.equal(site.pageTitle(long), long);
});

test('breadcrumbs are numbered and use full addresses', () => {
  const { itemListElement: steps } = site.breadcrumbs(new URL('https://x.test'), [['All', '/peaks/'], ['K2', '/peaks/k2/']]);
  assert.deepEqual(steps.map((s) => [s.position, s.item]), [[1, 'https://x.test/peaks/'], [2, 'https://x.test/peaks/k2/']]);
});

test('every guide, written or put together from data, meets the guide rules', () => {
  const ids = new Set(peaks.PEAKS.map((p) => p.id));
  const bad = Object.entries(guides.CONTENT).flatMap(([id, g]) => checkGuide(id, g, guides.ROUTES[id], ids));
  assert.deepEqual(bad, []);
});

test('every peak has either a guide or a story and a reason why there is no walk', () => {
  for (const { id } of peaks.PEAKS) {
    const access = approach.accessOf(id);
    assert.equal(access === null, peaks.GUIDES.has(id), id);
    if (!access) continue;
    assert.ok(access.h && access.p.length && approach.storyOf(id).p.length, id);
    // Travel advice needs a source. A page that only says "no mapped path" does not give any.
    if (access.plan.length || APPROACHES[id].why !== 'unmapped') assert.ok(access.sources.length, `${id} has no source`);
  }
});

test('closed areas never get a walk', () => {
  for (const id of ['gasherbrum-i', 'saltoro-kangri', 'gyong-kangri', 'p-r-kanthi', 'noshaq', 'saraghrar', 'mount-sikaram', 'koh-i-chiltan', 'shashan-mountains']) assert.ok(!peaks.GUIDES.has(id), id);
});

test('no walk comes within 16 km of the Line of Control or 48 km of the Afghan border at any point', () => {
  for (const id of approach.WALKS) {
    const [control, afghan] = APPROACHES[id].clear;
    assert.ok(control === null || control >= 16, `${id} comes ${control} km from the Line of Control`);
    assert.ok(afghan === null || afghan >= 48, `${id} comes ${afghan} km from the Afghan border`);
  }
});

test('walks climb, stay below the climbing ground and say that the summit is for climbers', () => {
  for (const id of approach.WALKS) {
    const { route } = guides.ROUTES[id], g = guides.CONTENT[id];
    assert.ok(route.at(-1)[2] > route[0][2], `${id} goes down`);
    assert.ok(Math.max(...route.map((r) => r[2])) < 5100, `${id} is too high`);
    if (g.type === 'Walk towards') assert.match(g.intro + g.qa[1].a, /climbers.*climbing team/s, id);
  }
});
