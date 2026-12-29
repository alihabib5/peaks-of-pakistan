// Unit tests for the patterns and rock settings behind the 3D ground.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

let vite, noise, groundOf, NEVER;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  noise = await vite.ssrLoadModule('/src/lib/noise.ts');
  ({ groundOf, NEVER } = await vite.ssrLoadModule('/src/lib/ground.ts'));
});
after(() => vite.close());

const PEAKS = JSON.parse(readFileSync('src/data/peaks.json', 'utf8'));

test('the patterns are the same on every visit', () => {
  assert.deepEqual(noise.noisePixels(), noise.noisePixels());
  assert.deepEqual(noise.cellPixels(), noise.cellPixels());
});

test('the smooth noise fills its cube and covers light and dark', () => {
  const d = noise.noisePixels(), values = d.filter((_, i) => i % 4 === 0);
  assert.equal(d.length, noise.NOISE_SIZE ** 3 * 4);
  assert.ok(values.reduce((a, b) => Math.min(a, b)) < 40 && values.reduce((a, b) => Math.max(a, b)) > 215);
});

test('the cells join up at the edges of the tile, so no seam shows', () => {
  const n = noise.CELL_SIZE, d = noise.cellPixels(), height = (x, y) => d[(y * n + x) * 4 + 2];
  const step = (pairs) => pairs.reduce((sum, [a, b]) => sum + Math.abs(a - b), 0) / pairs.length;
  // the tile's edge lies between two cells, so compare it with the other places where two cells meet
  const rows = [...Array(n).keys()], side = n / noise.CELLS, meets = [...Array(noise.CELLS - 1).keys()].map((c) => (c + 1) * side);
  const across = meets.map((x) => step(rows.map((y) => [height(x - 1, y), height(x, y)])));
  const down = meets.map((y) => step(rows.map((x) => [height(x, y - 1), height(x, y)])));
  assert.ok(step(rows.map((y) => [height(n - 1, y), height(0, y)])) <= Math.max(...across), 'left and right');
  assert.ok(step(rows.map((x) => [height(x, n - 1), height(x, 0)])) <= Math.max(...down), 'top and bottom');
});

test('every range has rock of its own', () => {
  const known = new Set(['Karakoram', 'Himalaya', 'Hindu Kush', 'South and west']);
  assert.deepEqual(PEAKS.filter((p) => !known.has(p.g)), []);
  assert.equal(new Set([...known].map((g) => groundOf('x', g).rock.join())).size, known.size);
});

test('every peak gets rock, and layers with a direction of length 1', () => {
  for (const p of PEAKS) {
    const g = groundOf(p.id, p.g, p.e);
    assert.ok(g.rock.every((c) => /^#[0-9a-f]{6}$/.test(c)), p.id);
    assert.ok(Math.abs(Math.hypot(...g.dip) - 1) < 1e-9 && g.dip[1] > 0.8, p.id);
  }
});

test('each mountain keeps its own layers', () => {
  assert.deepEqual(groundOf('k2', 'Karakoram', 8611), groundOf('k2', 'Karakoram', 8611));
  assert.notDeepEqual(groundOf('k2', 'Karakoram', 8611).dip, groundOf('broad-peak', 'Karakoram', 8047).dip);
});

test('ice lies in the valleys of the high peaks, and nowhere else', () => {
  assert.ok(groundOf('gasherbrum-i', 'Karakoram', 8080).ice < 4571, 'Concordia is ice');
  assert.equal(groundOf('miranjani', 'Himalaya', 2992).ice, NEVER);
  assert.equal(groundOf('mingli-sar', 'Karakoram', 6050).ice, NEVER, 'Shimshal Pass is grassland');
});

test('the ice on the K2 trek begins just above Paiju', () => {
  const { ice } = groundOf('k2', 'Karakoram', 8611);
  assert.ok(ice > 3385 && ice < 3829, 'between Paiju and Khoburtse');
});

test('a peak from an unknown range still gets rock', () => {
  assert.equal(groundOf('somewhere', 'Nowhere').rock.length, 2);
});
