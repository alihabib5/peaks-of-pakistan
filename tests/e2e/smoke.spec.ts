// Smoke: every kind of page opens, shows its 3D, fits the screen and reports no errors.
import { expect, test } from '@playwright/test';

const PAGES: [path: string, scene: string | null][] = [
  ['/', '#hero'], ['/peaks/', null], ['/guides/', null], ['/about/', null],
  ['/peaks/broad-peak/', '#pstage'], ['/guides/k2/', '#gstage'], ['/guides/makra/', '#gstage'], ['/guides/tilla-jogian/', '#gstage'],
  ['/guides/masherbrum/', '#gstage'], ['/peaks/gasherbrum-i/', '#pstage'], ['/peaks/momhil-sar/', '#pstage'],
  ['/tours/noshaq/', '#gstage'], ['/tours/sakesar/', '#gstage'],
];

for (const [path, scene] of PAGES) test(`${path} opens`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });

  expect((await page.goto(path))!.status()).toBe(200);
  await expect(page.locator('h1')).toBeVisible();
  if (scene) {
    await page.locator(scene).scrollIntoViewIfNeeded();
    await expect(page.locator(`${scene} > canvas`)).toBeVisible();
    await expect(page.locator(`${scene} .load`)).toHaveCount(0);
  }
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'nothing runs off the side').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('an unknown address shows the 404 page', async ({ page }) => {
  expect((await page.goto('/peaks/not-a-peak/'))!.status()).toBe(404);
  await expect(page.locator('h1')).toBeVisible();
});
