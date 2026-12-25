// Checks every built page in dist/: search tags, structured data, sitemap, links and files. Run after a build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist', TITLE_MAX = 70, DESC = [25, 165], CLICKS = 3, SHARE_KB = 300;
assert.ok(existsSync(`${DIST}/index.html`), 'run "npm run build" first');

// Google Search Console's proof of ownership: a one-line file, not a page. Deleting it ends the verification.
const GOOGLE = 'google98d75e0bb1b77113.html';
const files = readdirSync(DIST, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.html') && f !== GOOGLE);
const decode = (s = '') => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const pages = files.map((f) => {
  const html = readFileSync(join(DIST, f), 'utf8');
  const pick = (re) => decode(html.match(re)?.[1]);
  return {
    html, path: `/${f.replace(/index\.html$/, '')}`,
    title: pick(/<title>([^<]*)/), description: pick(/<meta name="description" content="([^"]*)/),
    canonical: pick(/<link rel="canonical" href="([^"]*)/), image: pick(/<meta property="og:image" content="([^"]*)/),
    noindex: /<meta name="robots" content="[^"]*noindex/.test(html),
    links: [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map((m) => decode(m[1])),
    assets: [
      ...[...html.matchAll(/(?:src|href)="(\/[^"#?]+\.[a-z0-9]+)"/g)].map((m) => m[1]),
      ...[...html.matchAll(/srcset="([^"]*)"/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(' ')[0])),
    ],
  };
});
const open = pages.filter((p) => !p.noindex), byPath = new Map(pages.map((p) => [p.path, p]));
const bad = (list, why) => assert.deepEqual(list, [], why);
const twins = (key) => open.map((p) => p[key]).filter((v, i, all) => all.indexOf(v) !== i);

test('titles are unique and fit a search result', () => {
  bad(twins('title'), 'used twice');
  bad(open.filter((p) => !p.title || p.title.length > TITLE_MAX).map((p) => `${p.path}: ${p.title}`));
});

test('descriptions are unique and a useful length', () => {
  bad(twins('description'), 'used twice');
  bad(open.filter((p) => p.description.length < DESC[0] || p.description.length > DESC[1]).map((p) => `${p.path}: ${p.description.length}`));
});

test('every page has one main heading, a language and a phone viewport', () => {
  bad(pages.filter((p) => (p.html.match(/<h1\b/g) ?? []).length !== 1).map((p) => p.path));
  bad(pages.filter((p) => !/<html[^>]*lang="en"/.test(p.html) || !/name="viewport"/.test(p.html)).map((p) => p.path));
});

test('canonical links name the page itself', () => {
  const { origin } = new URL(readFileSync(`${DIST}/robots.txt`, 'utf8').match(/Sitemap: (\S+)/)[1]);
  bad(open.filter((p) => p.canonical !== origin + p.path).map((p) => `${p.path}: ${p.canonical}`));
});

test('share pictures exist and are light', () => {
  const files = [...new Set(pages.map((p) => join(DIST, new URL(p.image).pathname)))];
  bad(files.filter((f) => !existsSync(f) || statSync(f).size > SHARE_KB * 1024));
});

test('structured data is valid JSON with full addresses', () => {
  let n = 0;
  for (const p of pages) for (const [, json] of p.html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)) {
    const data = JSON.parse(json);
    n++;
    assert.equal(data['@context'], 'https://schema.org', p.path);
    for (const part of [data, ...(data['@graph'] ?? [])]) for (const s of part.itemListElement ?? []) assert.match(s.item ?? s.url, /^https:\/\//, p.path);
  }
  assert.ok(n > 150, `only ${n} blocks`);
});

test('the sitemap lists every open page and nothing else', () => {
  const index = readFileSync(`${DIST}/sitemap-index.xml`, 'utf8');
  const listed = [...index.matchAll(/<loc>([^<]*)/g)].flatMap((m) => [...readFileSync(join(DIST, new URL(m[1]).pathname), 'utf8').matchAll(/<loc>([^<]*)/g)].map((x) => new URL(x[1]).pathname));
  assert.deepEqual(listed.sort(), open.map((p) => p.path).sort());
  assert.match(readFileSync(`${DIST}/robots.txt`, 'utf8'), /^Sitemap: https:\/\/\S+\/sitemap-index\.xml$/m);
});

test('no link or file on any page is missing', () => {
  const missing = pages.flatMap((p) => [
    ...p.links.filter((h) => h.startsWith('/')).map((h) => new URL(h, 'http://x')).filter((u) => !byPath.has(u.pathname) || (u.hash && !byPath.get(u.pathname).html.includes(`id="${u.hash.slice(1)}"`))).map((u) => `${p.path} -> ${u.pathname}${u.hash}`),
    ...p.assets.filter((a) => !existsSync(join(DIST, a))).map((a) => `${p.path} -> ${a}`),
  ]);
  bad([...new Set(missing)]);
});

test(`every open page is within ${CLICKS} clicks of the home page`, () => {
  const seen = new Map([['/', 0]]), queue = ['/'];
  for (let at; (at = queue.shift());) for (const h of byPath.get(at)?.links ?? []) {
    const to = h.startsWith('/') && new URL(h, 'http://x').pathname;
    if (to && !seen.has(to)) { seen.set(to, seen.get(at) + 1); queue.push(to); }
  }
  bad(open.filter((p) => !(seen.get(p.path) <= CLICKS)).map((p) => p.path));
});

test('no page depends on another website to show its text', () => {
  bad(pages.filter((p) => /<(?:link rel="stylesheet"|script)[^>]*(?:href|src)="https?:/.test(p.html)).map((p) => p.path));
});

test('every peak page leads to a walk or explains why there is none, with sources', () => {
  const peakPages = pages.filter((p) => /^\/peaks\/[^/]+\/$/.test(p.path));
  assert.ok(peakPages.length > 100);
  bad(peakPages.filter((p) => {
    const id = p.path.split('/')[2];
    return !p.html.includes(`href="/guides/${id}/"`) && !(/No walk here|No mapped path yet/.test(p.html) && />Sources</.test(p.html));
  }).map((p) => p.path));
});

test('every picture card has the terrain it is drawn from', () => {
  bad([...new Set(pages.flatMap((p) => [...p.html.matchAll(/<canvas[^>]*data-k="([^"]+)"/g)].map((m) => m[1])))].filter((id) => !existsSync(`${DIST}/terrain/card/${id}.webp`)));
});

test('every tour gives the reason for having no walk, with sources', () => {
  const tours = pages.filter((p) => p.path.startsWith('/tours/'));
  assert.ok(tours.length > 100);
  bad(tours.filter((p) => !/No walk here|No mapped path yet/.test(p.html) || !/>Sources</.test(p.html)).map((p) => p.path));
});

test('the Google verification file is there, unchanged', () => {
  assert.equal(readFileSync(join(DIST, GOOGLE), 'utf8').trim(), `google-site-verification: ${GOOGLE}`);
  assert.match(byPath.get('/').html, /<meta name="google-site-verification" content="[\w-]{43}"/);
});
