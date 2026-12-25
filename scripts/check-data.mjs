// Checks the peak list and terrain index before a build: run `npm run check`.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { checkGuide } from './check-guide.mjs';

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

// Route guides: one content file, one route file and one terrain model each
const written = readdirSync('src/data/guides').map((f) => f.replace('.json', ''));
for (const id of written) {
  if (!ids.has(id)) { errors.push(`guide ${id}: no such peak`); continue; }
  if (!existsSync(`public/terrain/${id}-trek.webp`) || !terrain[`${id}-trek`]) errors.push(`guide ${id}: terrain model is missing`);
  if (!existsSync(`src/data/routes/${id}.json`)) { errors.push(`guide ${id}: route is missing`); continue; }
  const read = (d) => JSON.parse(readFileSync(`src/data/${d}/${id}.json`, 'utf8'));
  errors.push(...checkGuide(id, read('guides'), read('routes'), ids));
}
const listed = readFileSync('src/lib/peaks.ts', 'utf8').match(/WRITTEN = new Set\(\[([^\]]*)\]/)[1].match(/[a-z0-9-]+/g);
for (const id of [...written, 'k2', 'makra']) if (!listed.includes(id)) errors.push(`guide ${id}: not in WRITTEN in src/lib/peaks.ts`);
for (const id of listed) if (!written.includes(id) && id !== 'k2' && id !== 'makra') errors.push(`WRITTEN lists ${id}, which has no guide`);

const unconfirmed = peaks.filter((p) => terrain[p.id]?.ok === false).map((p) => p.n);
// Every peak without a walk has a tour from the air (scripts/tours.py)
const tours = JSON.parse(readFileSync('src/data/tours.json', 'utf8'));
// Every other peak has either a mapped walk towards it or a reason why not (scripts/approaches.py)
const load = (f) => JSON.parse(readFileSync(`src/data/${f}.json`, 'utf8'));
const approaches = load('approaches'), regions = load('regions'), stories = load('stories'), walks = load('walks');
for (const id of ids) {
  const a = approaches[id];
  if (listed.includes(id) !== !a) errors.push(`${id}: ${a ? 'has a written guide and an entry in approaches.json' : 'is missing from approaches.json; run scripts/approaches.py'}`);
  else if (a && !a.route && !['control', 'afghan', 'permission', 'unmapped'].includes(a.why)) errors.push(`${id}: no walk and no reason`);
  else if (a && !a.route !== (id in tours)) errors.push(`${id}: tours.json and approaches.json disagree, run scripts/tours.py`);
  else if (a && !!a.route !== walks.includes(id)) errors.push(`${id}: walks.json and approaches.json disagree`);
  if (a?.region && !regions[a.region]) errors.push(`${id}: unknown region ${a.region}`);
}
for (const [id, s] of Object.entries(stories)) if (!ids.has(id) || !s.h || !s.p?.length || !/^https:/.test(s.url)) errors.push(`story ${id}: needs a known peak, a heading, text and a source`);

console.log(`${listed.length} written guides, ${walks.length} mapped walks, ${Object.keys(stories).length} stories`);
console.log(`${peaks.length} peaks, ${Object.keys(terrain).length} terrain entries`);
console.log(`${unconfirmed.length} with unconfirmed height: ${unconfirmed.join(', ')}`);
if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Data OK');
