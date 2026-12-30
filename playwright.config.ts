import { defineConfig, devices } from '@playwright/test';

// Tests the built site in dist/. Chrome comes from this computer; Safari's engine from "npx playwright install webkit".
const PORT = 4400, chrome = { channel: 'chrome' as const };

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'node_modules/.cache/playwright',
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: { command: 'node tests/server.mjs', env: { PORT: String(PORT) }, port: PORT, reuseExistingServer: false },
  projects: [
    { name: 'phone-layout', testMatch: /phone|motion/, use: { ...devices['iPhone 14'] } },
    { name: 'small-android', testIgnore: /slow|phone|motion/, use: { ...devices['Galaxy S9+'], ...chrome, viewport: { width: 360, height: 640 } } },
    { name: 'pixel', testIgnore: /slow|phone|motion/, use: { ...devices['Pixel 7'], ...chrome } },
    { name: 'iphone', testIgnore: /slow|phone|motion/, use: { ...devices['iPhone 14'] } },
    { name: 'ipad', testIgnore: /slow|phone|motion/, use: { ...devices['iPad Mini'] } },
    { name: 'laptop', testIgnore: /slow|phone/, use: { ...devices['Desktop Chrome'], ...chrome, viewport: { width: 1366, height: 768 } } },
    { name: 'big-screen', testIgnore: /slow|phone|motion/, use: { ...devices['Desktop Chrome'], ...chrome, viewport: { width: 1920, height: 1080 } } },
    { name: 'slow-network', testMatch: /slow/, use: { ...devices['Pixel 7'], ...chrome } },
  ],
});
