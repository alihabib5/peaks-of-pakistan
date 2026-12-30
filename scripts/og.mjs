// Draws the share pictures in public/og (1200 x 630) from the 3D guides, and the phone home-screen icon.
// Run after a build, with Chrome installed:  npm run build && npm run og [guide ids]
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { mkdirSync, readFileSync } from 'node:fs';
import { startServer } from '../tests/server.mjs';

const OUT = 'public/og', SIZE = { width: 1200, height: 630 }, AT_ONCE = 3;
const written = readFileSync('src/lib/peaks.ts', 'utf8').match(/WRITTEN = new Set\(\[([^\]]*)\]/)[1].match(/[a-z0-9-]+/g);
const listed = [...written, ...JSON.parse(readFileSync('src/data/walks.json', 'utf8'))];
const wanted = process.argv.slice(2);
const HIDE = `header,.scene,.prof,.skip,#steps{visibility:hidden!important}#gstage{position:fixed!important;inset:0!important;height:630px!important}#steps{margin-top:0!important}
  .og{position:fixed;z-index:9;left:56px;top:50%;translate:0 -50%;width:470px;color:var(--paper)}
  .og h1{font-size:84px;line-height:.98;color:var(--paper);text-shadow:4px 4px 0 var(--apricot),0 0 30px var(--night);margin:0}
  .og p{font:650 27px/1.3 var(--sans);margin:26px 0 0;text-wrap:balance;text-shadow:0 1px 10px var(--night)}`;

mkdirSync(OUT, { recursive: true });
const server = await startServer(0), base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome' });

/** at: the stop to stand at, 0 for the opening view. */
async function draw({ file, page: path, title, line, at = 0 }) {
  const page = await browser.newPage({ viewport: SIZE, reducedMotion: 'reduce' });
  await page.goto(base + path);
  await page.waitForSelector('#gstage > canvas', { timeout: 60000 });
  await page.addStyleTag({ content: HIDE });
  const words = [title ?? (await page.textContent('#s0 h1')), line];
  await page.evaluate(([h, p, stop]) => {
    const box = document.createElement('div');
    box.className = 'og';
    const longest = Math.max(...h.split(/\s+/).map((w) => w.length));
    box.append(Object.assign(document.createElement('h1'), { textContent: h, style: longest > 12 ? 'font-size:72px' : '' }), Object.assign(document.createElement('p'), { textContent: p }));
    document.body.append(box);
    document.querySelector(`#s${stop}`).scrollIntoView({ block: 'center', behavior: 'instant' });
    dispatchEvent(new Event('scroll')); // draws a frame at the new size
  }, [...words, at]);
  await page.waitForTimeout(2500);
  await sharp(await page.screenshot()).jpeg({ quality: 78, mozjpeg: true }).toFile(`${OUT}/${file}.jpg`);
  await page.close();
  console.log(file);
}

const jobs = [
  { file: 'home', page: '/guides/k2/', title: 'Peaks of Pakistan', at: 7, line: '3D route guides to the mountains of Pakistan' },
  ...listed.map((id) => ({ file: id, page: `/guides/${id}/`, line: 'Peaks of Pakistan: walk the route in 3D' })),
].filter((j) => !wanted.length || wanted.includes(j.file));
await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let j; (j = jobs.shift());) await draw(j); }));
await sharp('public/favicon.svg', { density: 600 }).resize(180, 180).flatten({ background: '#123b33' }).png().toFile('public/apple-touch-icon.png');
await browser.close();
server.close();
