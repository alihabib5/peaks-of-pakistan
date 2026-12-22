// Checks the peak list and terrain index before a build: run `npm run check`.
import { readFileSync, existsSync } from 'node:fs';

const peaks = JSON.parse(readFileSync('src/data/peaks.json', 'utf8'));
const terrain = JSON.parse(readFileSync('src/data/terrain.json', 'utf8'));
const errors = [];
const ids = new Set();

for (const p of peaks) {
  if (ids.has(p.id)) errors.push(`duplicate id ${p.id}`);
  ids.add(p.id);
  if (!/^[a-z0-9-]+$/.test(p.id)) errors.push(`${p.id}: id must be lower case letters, digits and hyphens`);
  for (const f of ['n', 'e', 'la', 'lo', 'g']) if (p[f] == null || p[f] === '') errors.push(`${p.id}: missing ${f}`);
  if (!(p.la > 23 && p.la < 38 && p.lo > 60 && p.lo < 78)) errors.push(`${p.id}: position outside Pakistan's box`);
  if (!terrain[p.id]) errors.push(`${p.id}: no terrain model in terrain.json`);
  else if (!existsSync(`public/terrain/${p.id}.webp`)) errors.push(`${p.id}: public/terrain/${p.id}.webp is missing`);
}
for (const k of ['k2-trek', 'makra']) if (!existsSync(`public/terrain/${k}.webp`)) errors.push(`public/terrain/${k}.webp is missing`);
if (!terrain.makra?.route?.length) errors.push('makra: route is missing');
if (!JSON.parse(readFileSync('src/data/k2-route.json', 'utf8')).length) errors.push('k2: route is missing');

const unconfirmed = peaks.filter((p) => terrain[p.id]?.ok === false).map((p) => p.n);
console.log(`${peaks.length} peaks, ${Object.keys(terrain).length} terrain entries`);
console.log(`${unconfirmed.length} with unconfirmed height: ${unconfirmed.join(', ')}`);
if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Data OK');
