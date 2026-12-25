import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The live address, used for canonical links, share pictures and the sitemap. Vercel fills in
// VERCEL_PROJECT_PRODUCTION_URL, so a custom domain added there is picked up on the next deploy.
// Elsewhere set SITE_URL, for example https://peaksofpakistan.pk
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.SITE_URL || (vercel ? `https://${vercel}` : 'https://peaksofpakistan.vercel.app');
const PRIVATE = '/ab/'; // internal review pages, also marked noindex

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [sitemap({ filter: (page) => !new URL(page).pathname.startsWith(PRIVATE) })],
});
