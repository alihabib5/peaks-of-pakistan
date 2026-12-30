import { test, expect, type Page } from '@playwright/test';

// Motion must help and never get in the way: nothing stays hidden, and people who switch motion off get none.
const faint = (page: Page) => page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.bottom > 80 && r.top < innerHeight * 0.85 && !e.closest('.step,.stage,.pmap') && +getComputedStyle(e).opacity < 0.99;
}).map((e) => e.tagName + '.' + e.className));
const jump = (page: Page, y: number) => page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);

test('what is on the first screen is never hidden, and lower sections rise into view', async ({ page }) => {
  await page.goto('/guides/makra/');
  expect(await faint(page)).toEqual([]);
  expect(await page.locator('.wait').count()).toBeGreaterThan(3);
  const [start, end] = await page.evaluate(() => [document.querySelector<HTMLElement>('#walk')!.offsetHeight, document.documentElement.scrollHeight]), screen = page.viewportSize()!.height;
  for (let y = start - screen; y < end; y += screen * 0.7) {
    await jump(page, y);
    await expect.poll(() => faint(page), { message: `at ${y}` }).toEqual([]);
  }
  await expect(page.locator('.wait')).toHaveCount(0);
});

test('a jump to the end of a long page shows its content', async ({ page }) => {
  await page.goto('/guides/');
  await jump(page, 1e6);
  await expect.poll(() => faint(page)).toEqual([]);
});

test('cards that are swiped sideways do not wait to be seen', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await page.goto('/');
  await page.locator('#fgrid').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(page.locator('#fgrid .wait')).toHaveCount(0); // also the ones off to the side
});

test('the walker glides to a stop and ends exactly on it', async ({ page }) => {
  await page.goto('/guides/makra/');
  // a jump shows one place, or two with the one it left; a busy computer draws few frames of the glide, so set off again if need be
  await expect(async () => {
    const seen = await page.evaluate(async () => {
      const go = (i: number) => document.querySelector('#s' + i)!.scrollIntoView({ block: 'center', behavior: 'instant' });
      const frames = async (n: number, out: string[] = []) => { while (n--) { await new Promise(requestAnimationFrame); out.push(document.querySelector('#pm')!.getAttribute('transform')!); } return out; };
      go(4); await frames(60);
      go(2); return frames(90);
    });
    expect(new Set(seen).size).toBeGreaterThan(3);
  }).toPass({ timeout: 30000 });
  await expect(page.locator('#hs')).toHaveText(/^2 of/);
  const [at, dot] = await page.evaluate(() => [document.querySelector('#pm')!, document.querySelectorAll('.stopbtn circle')[1]].map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }));
  expect(Math.abs(at - dot)).toBeLessThan(4);
});

test('a stop card is clear at its stop and fades once it is passed', async ({ page }) => {
  await page.goto('/guides/makra/');
  const card = page.locator('#s2>div'), opacity = () => card.evaluate((e) => +getComputedStyle(e).opacity);
  await page.locator('#s2').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect.poll(opacity).toBe(1);
  await page.evaluate(() => scrollBy({ top: innerHeight * 0.6, behavior: 'instant' }));
  await expect.poll(opacity).toBeLessThan(0.1);
});

test('Play moves the page smoothly and stops when the page is touched', async ({ page }) => {
  await page.goto('/guides/makra/');
  await page.locator('#play').click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(150);
  await page.evaluate(() => document.querySelector('#gstage')!.dispatchEvent(new Event('touchstart', { bubbles: true })));
  await expect(page.locator('#play')).not.toHaveText('Pause');
});

test('people who switch motion off get none', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  await page.goto('/peaks/makra/');
  expect(await page.locator('.wait').count()).toBe(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  await page.goto('/guides/makra/');
  await expect(page.locator('#gstage canvas')).toBeAttached();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.locator('#s2').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(page.locator('#hs')).toHaveText(/^2 of/, { timeout: 1000 });
  await page.close();
});

test('quick scrolling back and forth, to both ends, never breaks the walker', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/guides/makra/');
  await expect(page.locator('#gstage canvas')).toBeAttached();
  await page.evaluate(async () => {
    const end = document.querySelector<HTMLElement>('#walk')!.offsetHeight;
    for (const y of [40, 0, end, 0, 300, 0, end, end - 200, 0]) {
      scrollTo({ top: y, behavior: 'instant' });
      for (let n = 0; n < 9; n++) await new Promise(requestAnimationFrame);
    }
  });
  await expect(page.locator('#hs')).toHaveText('Start');
  await expect(page.locator('#pk')).toHaveText('0.0 km');
  expect(errors).toEqual([]);
});

test('no stop card is lost in print, for the keyboard, or when the phone is turned', async ({ page }) => {
  const opacity = (i: number) => page.locator(`#s${i}>div`).evaluate((e) => +getComputedStyle(e).opacity);
  await page.setViewportSize({ width: 393, height: 660 });
  await page.goto('/guides/makra/');
  await page.evaluate(() => scrollTo({ top: innerHeight * 0.75, behavior: 'instant' }));
  await expect.poll(() => opacity(0)).toBeLessThan(0.1);

  await page.emulateMedia({ media: 'print' });
  expect(await opacity(0)).toBe(1);
  expect(await opacity(3)).toBe(1);
  await page.emulateMedia({ media: 'screen' });

  await page.locator('#play').evaluate((e) => (e as HTMLElement).focus({ preventScroll: true, focusVisible: true } as FocusOptions));
  await page.keyboard.press('Shift'); // now the page is used by keyboard
  await expect.poll(() => opacity(0)).toBe(1);

  await page.setViewportSize({ width: 852, height: 340 });
  // whichever stop is nearest to the middle of the screen has a clear card
  await expect.poll(() => page.evaluate(() => {
    const off = (e: Element) => { const r = e.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - innerHeight / 2) / r.height; };
    const near = [...document.querySelectorAll('.step')].sort((a, b) => off(a) - off(b))[0];
    return off(near) > 0.3 || +getComputedStyle(near.firstElementChild!).opacity > 0.9;
  })).toBe(true);
});

test('a quick tap finds its button while the scene panel is still sliding up', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await page.goto('/guides/makra/');
  await expect(page.locator('#gstage canvas')).toBeAttached();
  // open the panel, hold its slide at the first moment, and tap where the button will come to rest
  const spot = await page.evaluate(() => {
    const scene = document.querySelector<HTMLDetailsElement>('#scene')!, middle = () => { const r = scene.querySelector('[data-v=winter]')!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    scene.open = true;
    const slides = scene.getAnimations();
    slides.forEach((a) => a.finish());
    const rest = middle();
    slides.forEach((a) => { a.currentTime = 0; a.pause(); });
    return { ...rest, moving: slides.length, from: middle().y - rest.y };
  });
  expect(spot.moving).toBe(1);
  expect(spot.from).toBeGreaterThan(1); // it really is held away from its place
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator('[data-v=winter]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#scene')).toHaveAttribute('open', '');
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
