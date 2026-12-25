// Unit tests for the 24-hour light of the 3D guides.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite, clock, partOfDay, lightAt;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  ({ clock, partOfDay, lightAt } = await vite.ssrLoadModule('/src/lib/daylight.ts'));
});
after(() => vite.close());

const HOURS = Array.from({ length: 24 * 4 }, (_, i) => i / 4);

test('the clock counts in 24 hours', () => {
  assert.deepEqual([0, 8, 13.25, 23.75].map(clock), ['00:00', '08:00', '13:15', '23:45']);
});

test('every part of the day has its name', () => {
  assert.deepEqual([0, 5.5, 9, 14, 18.5, 22].map(partOfDay), ['Night', 'Dawn', 'Morning', 'Afternoon', 'Dusk', 'Night']);
});

test('noon is bright, midnight is moonlit', () => {
  const noon = lightAt(12), midnight = lightAt(0);
  assert.ok(noon.power === 1 && noon.night === 0 && !noon.moon);
  assert.ok(midnight.moon && midnight.night === 1 && midnight.power > 0 && midnight.power < 0.5);
});

test('the light always comes from above', () => {
  for (const h of HOURS) assert.ok(lightAt(h).dir[1] > 0, clock(h));
});

test('light changes smoothly all day, and across midnight', () => {
  for (const h of HOURS) {
    const a = lightAt(h), b = lightAt((h + 0.25) % 24);
    assert.ok(Math.abs(a.night - b.night) < 0.3 && Math.abs(a.power - b.power) < 0.6, clock(h));
    if (a.moon !== b.moon) assert.ok(Math.min(a.power, b.power) < 0.1, `${clock(h)} jumps from sun to moon`);
  }
});
