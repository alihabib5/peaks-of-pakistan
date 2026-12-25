// Unit tests for the tours from the air.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite, peaks, tours, guides, approach;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  [peaks, tours, guides, approach] = await Promise.all(['peaks', 'tours', 'guides', 'approach'].map((f) => vite.ssrLoadModule(`/src/lib/${f}.ts`)));
});
after(() => vite.close());

test('every peak has exactly one guide: a walk or a tour', () => {
  for (const { id } of peaks.PEAKS) {
    assert.notEqual(peaks.GUIDES.has(id), id in tours.TOURS, id);
    assert.equal(peaks.peakUrl(id), peaks.GUIDES.has(id) ? `/guides/${id}/` : `/tours/${id}/`);
  }
});

test('a tour says it is not a path, and its peak has a reason for having no walk', () => {
  for (const id of Object.keys(tours.TOURS)) {
    const t = tours.tourOf(id);
    assert.match(t.intro, /not a path you can walk/, id);
    assert.doesNotMatch(t.stops.map((s) => s.t).join(' '), /undefined|NaN|\bwalk\b|\btrail\b/, id);
    assert.ok(approach.accessOf(id).h, id);
  }
});

test('a flight goes from low ground over the top, with its stops in order', () => {
  for (const [id, t] of Object.entries(tours.TOURS)) {
    const ks = t.stops.map((s) => s.k), end = t.route.at(-1)[3];
    assert.ok(t.stops.length >= 3 && t.stops.some((s) => s.kind === 'top'), id);
    assert.ok(ks.every((k, i) => k <= end && (i === 0 || k > ks[i - 1])), `${id}: ${ks}`);
    assert.ok(t.route[0][2] < t.top, `${id} starts above the top`);
  }
});

test('the text of each stop matches what was measured', () => {
  for (const [id, t] of Object.entries(tours.TOURS)) {
    const said = tours.tourOf(id).stops, km = t.route.map((r) => r[3]), top = t.stops.find((s) => s.kind === 'top').k;
    const at = (k) => t.route[km.findIndex((x) => x >= k - 0.06)]?.[2];
    t.stops.forEach((s, i) => {
      if (s.kind === 'far') assert.match(said[i].t, Math.abs(s.drop) <= 30 ? /about as high/ : s.drop > 0 ? /lower/ : /higher/, id);
      if (s.kind === 'steep') for (const k of km.filter((x) => x <= top - 1.06)) assert.ok(at(k + 1) - at(k) <= s.up * 1.12 + 25, `${id}: steeper at ${k} km`);
      if (s.kind === 'top' && t.over > 30) assert.match(said[i].t, /beside it is higher/, id);
    });
  }
});

test('a peak with an unconfirmed height is never shown as certain', () => {
  const unsure = Object.keys(tours.TOURS).filter((id) => peaks.TERRAIN[id].ok === false);
  assert.ok(unsure.length > 10);
  for (const id of unsure) {
    const t = tours.tourOf(id);
    assert.match(t.intro, /not confirmed/, id);
    assert.match(t.desc, /not confirmed/, id);
    assert.ok(t.stops.every((s) => s.n !== peaks.BY[id].n), id);
  }
});

test('directions are named clockwise from north', () => {
  assert.deepEqual([0, 44, 90, 180, 270, 350, 540, -45].map(tours.wind), ['north', 'north-east', 'east', 'south', 'west', 'north', 'south', 'north-west']);
});

test('a peak without a walk is offered three full guides', () => {
  const more = guides.moreGuides('noshaq');
  assert.equal(more.length, 3);
  assert.ok(more.every((c) => peaks.WRITTEN.has(c.id)));
});
