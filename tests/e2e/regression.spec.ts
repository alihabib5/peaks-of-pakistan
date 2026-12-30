// Regression: things that worked, or that broke once and were fixed.
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';

test('search finds a peak by part of its name, in English and Urdu', async ({ page }) => {
  await page.goto('/peaks/');
  const shown = page.locator('#list li:visible'), all = await shown.count();
  await page.fill('#q', 'raka');
  await expect(shown).toHaveCount(1);
  await expect(shown).toContainText('Rakaposhi');
  await page.fill('#q', 'راکاپوشی');
  await expect(shown).toHaveCount(1);
  await page.fill('#q', 'zzzz');
  await expect(page.locator('#count')).toContainText('No peak matches');
  await page.fill('#q', '');
  await expect(shown).toHaveCount(all);
});

test('range and height filters work together', async ({ page }) => {
  await page.goto('/peaks/');
  await page.selectOption('#rg', 'Karakoram');
  await page.selectOption('#ht', '8000-9999');
  const names = await page.locator('#list li:visible b').allTextContents();
  expect(names).toContain('K2');
  expect(names).not.toContain('Nanga Parbat');
});

for (const path of ['/', '/peaks/']) test(`the map on ${path} fills its place`, async ({ page, viewport }) => {
  await page.goto(path); // it once had no width at all in Safari
  const box = (await page.locator('.pmap').boundingBox())!;
  expect(box.width).toBeGreaterThan(Math.min(viewport!.width * 0.8, 500));
  expect(box.height).toBeGreaterThan(280);
  await expect(page.locator('.pmap .world')).toHaveAttribute('style', /transform/);
});

test('a range button moves the map', async ({ page }) => {
  await page.goto('/');
  const world = page.locator('#map .world');
  await expect(world).toHaveAttribute('style', /transform/); // the first drawing is done
  const before = await world.getAttribute('style');
  await page.locator('#map').getByRole('button', { name: /Hindu Kush/ }).click();
  await expect.poll(() => world.getAttribute('style')).not.toBe(before);
});

test('the menu reaches every main page', async ({ page }) => {
  await page.goto('/');
  if (await page.locator('header .menu').isVisible()) await page.locator('header .menu').click();
  for (const path of ['/peaks/', '/guides/', '/about/']) await expect(page.locator(`header a[href="${path}"]:visible`).first()).toBeVisible();
  await page.locator('header a[href="/guides/"]:visible').first().click();
  await expect(page).toHaveURL(/\/guides\/$/);
});

test('a guide moves from stop to stop', async ({ page }) => {
  await page.goto('/guides/k2/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  await expect(page.locator('#hs')).toHaveText('Start');
  await expect(page.locator('#bprev')).toBeDisabled();
  await page.locator('#bnext').click();
  await expect(page.locator('#hs')).toHaveText(/^1 of/);
  await page.locator('#bnext').click();
  await expect(page.locator('#hs')).toHaveText(/^2 of/);
  await page.locator('#bprev').click();
  await expect(page.locator('#hs')).toHaveText(/^1 of/);
});

test('each dot on the height chart opens its own stop', async ({ page }) => {
  await page.goto('/guides/nanga/');
  const dots = page.locator('#psvg [data-i]'), n = await dots.count();
  expect(n).toBeGreaterThan(3);
  for (const i of [n - 1, 1]) { // buttons once covered each other here
    const want = await dots.nth(i).getAttribute('data-i');
    await dots.nth(i).click();
    await expect(page.locator('#hs')).toHaveText(new RegExp(`^${want} of`));
  }
});

test('season buttons keep one choice pressed', async ({ page }) => {
  await page.goto('/guides/makra/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  if (!(await page.locator('#scene').getAttribute('open').then((v) => v !== null))) await page.locator('#scene summary').click();
  // while a button moves, Playwright scrolls the page to try again, and scrolling closes the panel
  await page.locator('#scene').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  await page.getByRole('button', { name: 'Winter' }).click();
  await expect(page.locator('[data-k=season] [aria-pressed=true]')).toHaveText(['Winter']);
});

test('a tour flies over the peak and says it is not a path', async ({ page }) => {
  await page.goto('/tours/gasherbrum-i/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  await expect(page.locator('#s0')).toContainText('not a path you can walk');
  await expect(page.locator('#play')).toHaveText('Play the tour');
  await page.locator('#bnext').click();
  await expect(page.locator('#hs')).toHaveText(/^1 of/);
  await page.locator('#play').evaluate((b: HTMLElement) => { b.click(); b.click(); }); // play, then stop
  await expect(page.locator('#play')).toHaveText('Play the tour');
  await expect(page.getByRole('heading', { name: /No walk here/ })).toHaveCount(1);
});

test('the time of day runs through all 24 hours', async ({ page }) => {
  await page.goto('/guides/k2/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  if ((await page.locator('#scene').getAttribute('open')) === null) await page.locator('#scene summary').click();
  const slider = page.locator('#tod'), sky = () => page.locator('#gstage').evaluate((el) => (el as HTMLElement).style.background);
  const day = await sky();
  await slider.fill('0');
  await expect(page.locator('#tlab')).toHaveText('00:00, night');
  await slider.fill('23.75');
  await expect(page.locator('#tlab')).toHaveText('23:45, night');
  await slider.fill('15');
  await expect(page.locator('#tlab')).toHaveText('15:00, afternoon');
  await expect.poll(sky).toBe(day);
});

test('the "Where to next?" cards of a walk get pictures', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/guides/masherbrum/');
  const cards = page.locator('.more canvas');
  for (let i = 0; i < 3; i++) {
    await cards.nth(i).scrollIntoViewIfNeeded();
    await expect.poll(() => cards.nth(i).evaluate((c: HTMLCanvasElement) => c.toDataURL().length), { timeout: 20_000 }).toBeGreaterThan(20_000);
  }
  expect(errors).toEqual([]);
});

test('featured cards all get a picture', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('#feat .fcard');
  for (let i = 0; i < await cards.count(); i += 2) await cards.nth(i).scrollIntoViewIfNeeded(); // phones swipe sideways
  await cards.last().scrollIntoViewIfNeeded();
  const blank = () => page.locator('#feat canvas').evaluateAll((all) => all.filter((c) => {
    const x = (c as HTMLCanvasElement).getContext('2d');
    return !x || x.getImageData(5, 5, 1, 1).data[3] === 0;
  }).length);
  await expect.poll(blank, { timeout: 30_000 }).toBe(0);
});

test('the site is readable without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL }), page = await context.newPage();
  await page.goto('/guides/nanga/');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('#s1 h2')).toBeVisible();
  await context.close();
});

/** Small bright points on a dark ground in the upper part of the 3D view. */
async function starsIn(page: Page) {
  const { data, info } = await sharp(await page.locator('#gstage > canvas').screenshot()).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info, gap = 6 * (await page.evaluate(() => Math.ceil(devicePixelRatio)));
  let n = 0;
  for (let y = gap; y < h * 0.15; y++) for (let x = gap; x < w - gap; x++) {
    const i = y * w + x, v = data[i], around = Math.max(data[i - gap], data[i + gap], data[i - gap * w], data[i + gap * w]);
    if (v > around + 25 && v >= data[i - 1] && v > data[i + 1] && v >= data[i - w] && v > data[i + w]) n++;
  }
  return n;
}

test('stars come out on a clear night and hide behind haze', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no drifting ice crystals, which also glint
  await page.goto('/guides/k2/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  await page.addStyleTag({ content: 'body *{visibility:hidden!important}#gstage>canvas{visibility:visible!important}' });
  const pick = (v: string) => page.locator(`[data-v="${v}"]`).evaluate((b: HTMLElement) => b.click());
  await page.locator('#tod').evaluate((t: HTMLInputElement) => { t.value = '0'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#s7').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })); // K2 from Concordia, with open sky
  await expect.poll(() => starsIn(page)).toBeGreaterThan(10);
  const clear = await starsIn(page);
  await pick('haze');
  await expect.poll(() => starsIn(page)).toBeLessThan(clear / 3); // a few snowy ridge tips still count as points
});

// The lake of Rush is mirrored in a second drawing of the land, so this guide uses every shader.
test('lakes, snow and night light draw without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/guides/rush/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  for (const hour of ['12', '18', '23']) {
    await page.locator('#tod').evaluate((t: HTMLInputElement, h) => { t.value = h; t.dispatchEvent(new Event('input', { bubbles: true })); }, hour);
    await page.waitForTimeout(150);
  }
  await page.locator('[data-v="snow"]').evaluate((b: HTMLElement) => b.click());
  await page.waitForTimeout(400);
  expect(errors).toEqual([]);
});
