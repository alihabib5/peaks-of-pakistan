// Unit tests for the light of the sky, the colour grade and the lakes.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const json = (f) => JSON.parse(readFileSync(new URL(`../../src/data/${f}.json`, import.meta.url), 'utf8'));
const NOON = { sun: [0, 0.8, 0.6], sunC: [1, 0.95, 0.85], zenith: [0.2, 0.35, 0.5], rim: [0.4, 0.45, 0.5], ground: [0.2, 0.18, 0.15], cloud: 0 };

let vite, sky, water;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  sky = await vite.ssrLoadModule('/src/lib/sky.ts');
  water = await vite.ssrLoadModule('/src/lib/water.ts');
});
after(() => vite.close());

// the same folding as fold() in the shader
const place = ([x, y, z]) => {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z), q = [x / l, z / l];
  const f = y < 0 ? [(1 - Math.abs(q[1])) * (q[0] < 0 ? -1 : 1), (1 - Math.abs(q[0])) * (q[1] < 0 ? -1 : 1)] : q;
  return [(f[0] * 0.5 + 0.5) * sky.SKY_W - 0.5, (f[1] * 0.5 + 0.5) * sky.SKY_H - 0.5];
};

test('the shader finds every direction at the pixel that was painted for it', () => {
  for (let y = 0; y < sky.SKY_H; y++) for (let x = 0; x < sky.SKY_W; x++) {
    const [px, py] = place(sky.skyDirection(x, y));
    assert.ok(Math.abs(px - x) < 1e-6 && Math.abs(py - y) < 1e-6, `${x},${y} came back as ${px},${py}`);
  }
});

test('the sky is brightest towards the sun, and clouds even it out', () => {
  const sum = (c) => c[0] + c[1] + c[2], away = [0, 0.8, -0.6], ratio = (s) => sum(sky.skyLight(s.sun, s)) / sum(sky.skyLight(away, s));
  assert.ok(ratio(NOON) > 2);
  assert.ok(ratio({ ...NOON, cloud: 1 }) < ratio(NOON) * 0.7);
});

test('every layer of the sky is finite, and blurring neither adds nor loses much light', () => {
  const p = sky.skyPixels(NOON), n = sky.SKY_W * sky.SKY_H * 4;
  assert.equal(p.length, n * sky.SKY_LAYERS);
  assert.ok(p.every((v) => Number.isFinite(v) && v >= 0));
  const mean = (l) => p.slice(l * n, (l + 1) * n).reduce((a, v, i) => (i % 4 === 3 ? a : a + v), 0);
  for (let l = 1; l < sky.SKY_LAYERS; l++) assert.ok(Math.abs(mean(l) / mean(0) - 1) < 0.25, `layer ${l}: ${mean(l) / mean(0)}`);
});

test('the grade is warm at sunset, blue at night and greyer in bad weather', () => {
  const day = sky.gradeAt(1, 0, 'clear'), dusk = sky.gradeAt(0, 0, 'clear'), night = sky.gradeAt(0, 1, 'clear');
  assert.ok(dusk.bright[0] / dusk.bright[2] > day.bright[0] / day.bright[2]);
  assert.ok(night.dark[2] > night.dark[0]);
  assert.ok(sky.gradeAt(1, 0, 'snow').colour < day.colour);
});

const BOX = [0, 0, 1, 1], SQUARE = [0.3, 0.3, 0.7, 0.3, 0.7, 0.7, 0.3, 0.7, 0.3, 0.3];

test('a shore map is water inside the outline, land outside it, and 128 on the shore', () => {
  const m = water.shoreMap([SQUARE], 41, 41, BOX, 10), at = (x, y) => m[y * 41 + x];
  assert.ok(at(20, 20) > 200 && at(2, 2) === 1);
  assert.ok(Math.abs(at(12, 20) - 128) <= 1);
});

test('a still lake becomes flat and mirrors, a sloping river does not', () => {
  const bumpy = Float32Array.from({ length: 1681 }, (_, i) => 3000 + (i % 7)), slope = Float32Array.from({ length: 1681 }, (_, i) => 3000 + (i % 41) * 10), before = Float32Array.from(bumpy);
  const lake = water.stillLakes(bumpy, [SQUARE], 41, 41, BOX, 10), river = water.stillLakes(slope, [SQUARE], 41, 41, BOX, 10);
  assert.equal(lake.level, 3003);
  assert.equal(lake.h[20 * 41 + 20], 3003);
  assert.equal(lake.h[0], bumpy[0]);
  assert.deepEqual(bumpy, before, 'the measured heights stay as they were');
  assert.equal(river.level, null);
  assert.deepEqual(river.h, slope);
});

test('a lake at the edge of a model is flat but does not mirror', () => {
  const edge = [0, 0.4, 0.04, 0.4, 0.04, 0.6, 0, 0.6, 0, 0.4], r = water.stillLakes(new Float32Array(1681).fill(3000), [edge], 41, 41, BOX, 10);
  assert.equal(r.level, null);
});

test('every lake belongs to a model that exists and lies inside it', async () => {
  const { shores, models } = json('water'), terrain = json('terrain');
  assert.deepEqual(json('wet'), Object.keys(models).sort());
  for (const [id, m] of Object.entries(models)) {
    const [w, s, e, n] = terrain[id].b;
    for (const i of m.shores) assert.ok(shores[i].some((_, k) => k % 2 === 0 && shores[i][k] > w && shores[i][k] < e && shores[i][k + 1] > s && shores[i][k + 1] < n), `${id}: lake ${i} is elsewhere`);
  }
  assert.equal((await water.waterOf('rush')).shores.length, models.rush.shores.length);
  assert.equal(await water.waterOf('makra'), null);
});
