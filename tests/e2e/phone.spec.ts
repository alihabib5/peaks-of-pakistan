import { test, expect, type Page } from '@playwright/test';

// The phone layout, upright and sideways: everything fits, can be tapped, and the 3D stays in view.
const SIZES = [
  { name: 'small phone', width: 320, height: 568 },
  { name: 'phone', width: 393, height: 660 }, // an iPhone with Safari's bars showing
  { name: 'phone sideways', width: 852, height: 340 },
  { name: 'small phone sideways', width: 568, height: 320 },
  { name: 'large phone sideways', width: 932, height: 370 },
];
const PAGES = ['/', '/peaks/', '/guides/', '/guides/k2/', '/tours/noshaq/', '/peaks/k2/', '/about/'];
const TAP = 44; // Apple's touch target, in points

const box = (page: Page, q: string) => page.locator(q).evaluate((e) => { const { left, top, right, bottom } = e.getBoundingClientRect(); return { left, top, right, bottom }; });
type Box = Awaited<ReturnType<typeof box>>;
const overlap = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

for (const { name, width, height } of SIZES) {
  test.describe(`${name}, ${width} x ${height}`, () => {
    test.use({ viewport: { width, height } });

    test('pages fit the screen and their controls are big enough to tap', async ({ page }) => {
      for (const url of PAGES) {
        await page.goto(url);
        const found = await page.evaluate((tap) => {
          const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1;
          const controls = [...document.querySelectorAll('a:not(.skip),button,input,select,summary')].filter(shown)
            .filter((e) => !(e.tagName === 'A' && e.closest('p,li') && getComputedStyle(e).display === 'inline')) // links inside a sentence
            .filter((e) => !e.closest('details:not([open])') || e.tagName === 'SUMMARY');
          return {
            wider: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            small: controls.map((e) => ({ r: e.getBoundingClientRect(), n: e.textContent!.trim() || e.id })).filter(({ r }) => r.height < tap - 0.5 || r.width < tap - 0.5).map(({ r, n }) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`),
          };
        }, TAP);
        expect(found, url).toEqual({ wider: 0, small: [] });
      }
    });

    test('a guide opens with its title and Play button on the first screen', async ({ page }) => {
      await page.goto('/guides/k2/');
      expect((await box(page, '#play')).bottom).toBeLessThanOrEqual(height);
      expect(overlap(await box(page, '#s0>div'), await box(page, '.prof'))).toBe(false);
    });

    test('no card or number runs into something else at any stop', async ({ page }) => {
      for (const url of ['/guides/k2/', '/guides/mingli-sar/', '/guides/tirich/', '/tours/noshaq/']) {
        await page.goto(url);
        const clashes = await page.evaluate(() => {
          const r = (q: string | Element) => (typeof q === 'string' ? document.querySelector(q)! : q).getBoundingClientRect();
          const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          const out: string[] = [];
          document.querySelectorAll('.step').forEach((step, i) => {
            step.scrollIntoView({ block: 'center', behavior: 'instant' });
            const card = r(step.firstElementChild!);
            if (i && card.top < r('header').bottom - 1) out.push(`card ${i} under the header`);
            if (hit(card, r('.prof'))) out.push(`card ${i} on the chart`);
          });
          document.querySelectorAll('.hud>div').forEach((d) => {
            const text = document.createRange(); text.selectNodeContents(d);
            if (hit(text.getBoundingClientRect(), r('.ctl'))) out.push(`"${d.textContent}" on the buttons`);
          });
          return out;
        });
        expect(clashes, url).toEqual([]);
      }
    });

    for (const url of ['/guides/k2/', '/tours/noshaq/']) {
      test(`stop cards leave the walker in view on ${url}`, async ({ page }) => {
        await page.goto(url);
        await expect(page.locator('#gstage canvas')).toBeAttached();
        const last = await page.locator('.step').count() - 1;
        for (const i of [2, last]) {
          await page.locator(`#s${i}`).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
          const card = await box(page, `#s${i}>div`), chart = await box(page, '.prof'), scene = await box(page, '#scene');
          expect(overlap(card, chart), `card ${i} and chart`).toBe(false);
          expect(overlap(card, scene), `card ${i} and Scene button`).toBe(false);
          // the name tag of this stop stands on the walker: its foot must be in the open part of the picture
          await expect.poll(async () => {
            const tag = await box(page, '.tag.on').catch(() => null);
            if (!tag) return 'no tag';
            const x = (tag.left + tag.right) / 2, spot = { left: x - 2, right: x + 2, top: tag.bottom - 4, bottom: tag.bottom };
            if (overlap(tag, scene)) return 'name tag under the Scene button';
            return overlap(spot, card) || overlap(spot, chart) || x < 0 || x > width || tag.bottom > height ? `covered ${JSON.stringify({ spot, card, chart })}` : 'in view';
          }, { message: `stop ${i}` }).toBe('in view');
        }
      });
    }

    test('the scene settings open in full and close again', async ({ page }) => {
      await page.goto('/guides/k2/');
      await expect(page.locator('#gstage canvas')).toBeAttached();
      await page.locator('#s2').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.locator('#scene summary').click();
      await page.locator('#scene').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished))); // it slides up
      const sheet = await box(page, '#scene');
      expect(sheet.top).toBeGreaterThanOrEqual(0);
      expect(sheet.bottom).toBeLessThanOrEqual(height + 1);
      await page.getByRole('button', { name: 'Winter' }).click();
      await expect(page.getByRole('button', { name: 'Winter' })).toHaveAttribute('aria-pressed', 'true');
      await page.locator('#gstage').click({ position: { x: width / 2, y: 6 } }); // tap the picture
      await expect(page.locator('#scene')).not.toHaveAttribute('open', '');
    });
  });
}

test('turning the phone keeps the walker in view and wide screens keep their layout', async ({ page }) => {
  const free = async () => {
    const tag = await box(page, '.tag.on'), card = await box(page, '#s4>div'), chart = await box(page, '.prof');
    return !overlap(tag, card) && !overlap(tag, chart);
  };
  await page.setViewportSize({ width: 393, height: 660 });
  await page.goto('/guides/k2/');
  await expect(page.locator('#gstage canvas')).toBeAttached();
  for (const size of [{ width: 393, height: 660 }, { width: 852, height: 340 }, { width: 393, height: 660 }]) {
    await page.setViewportSize(size);
    await page.locator('#s4').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect.poll(free, { message: `${size.width} x ${size.height}` }).toBe(true);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('#scene summary')).toContainText('Scene');
  expect((await box(page, '#s4>div')).right).toBeLessThan((await box(page, '.prof')).left);
});

test('scrolling on closes the scene settings, so the stop cards are not hidden', async ({ page }) => {
  await page.goto('/guides/k2/');
  await expect(page.locator('#gstage canvas')).toBeAttached();
  await page.locator('#scene summary').click();
  await expect(page.locator('#walk')).toHaveClass(/tuning/);
  await page.evaluate(() => scrollBy(0, 200));
  await expect(page.locator('#scene')).not.toHaveAttribute('open', '');
  await expect(page.locator('#walk')).not.toHaveClass(/tuning/);
});
