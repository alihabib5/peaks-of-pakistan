// Slow and broken connections: text comes first, 3D follows, and a failure is explained.
import { expect, test, type Page } from '@playwright/test';

const NETWORKS = {
  'slow 4G': { kbps: 1600, latency: 150, text: 2500, scene: 15_000 },
  '3G': { kbps: 700, latency: 300, text: 4000, scene: 30_000 },
};

async function throttle(page: Page, kbps: number, latency: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: (kbps * 1000) / 8, uploadThroughput: (kbps * 500) / 8 });
}

for (const [name, net] of Object.entries(NETWORKS)) for (const path of ['/', '/guides/nanga/', '/peaks/broad-peak/']) {
  test(`${name}: ${path}`, async ({ page }) => {
    await throttle(page, net.kbps, net.latency);
    const start = Date.now();
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('.stage > canvas')).toBeAttached({ timeout: net.scene });
    const scene = Date.now() - start, text = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0].startTime);
    console.log(`${name} ${path} text ${(text / 1000).toFixed(1)} s, 3D ${(scene / 1000).toFixed(1)} s`);
    expect(text, 'first text').toBeLessThan(net.text);
  });
}

test('a dropped terrain download is tried again', async ({ page }) => {
  let n = 0;
  await page.route('**/terrain/nanga-trek.webp', (r) => (++n === 1 ? r.abort() : r.continue()));
  await page.goto('/guides/nanga/');
  await expect(page.locator('#gstage > canvas')).toBeVisible();
  expect(n).toBe(2);
});

for (const [path, stage] of [['/peaks/broad-peak/', '#pstage'], ['/guides/nanga/', '#gstage']]) test(`${path} says so when the 3D cannot load, and keeps its text`, async ({ page }) => {
  await page.route('**/terrain/*.webp', (r) => r.abort());
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('h1')).toBeVisible();
  await page.unroute('**/terrain/*.webp');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator(`${stage} > canvas`)).toBeVisible();
});

test('trying again while offline keeps the page', async ({ page, context }) => {
  await page.route('**/terrain/*.webp', (r) => r.abort());
  await page.goto('/guides/nanga/');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await context.setOffline(true);
  await retry.click();
  await expect(page.getByText('still offline')).toBeVisible();
  await expect(page.locator('h1')).toBeVisible();
});

test('zooming the map while offline keeps its picture', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('.pmap .world')).toHaveAttribute('style', /transform/);
  await context.setOffline(true);
  await page.locator('.mzoom button').first().click();
  await page.waitForTimeout(1000);
  expect(await page.locator('.pmap img.base').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});
