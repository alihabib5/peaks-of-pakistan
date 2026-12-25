# Peaks of Pakistan

3D route guides and terrain models for the mountains of Pakistan. A static website built with Astro and three.js: no server, no database.

## What is in the first launch

| Page | Address | Count |
|---|---|---|
| Home: 3D hero, featured peaks, map and search | `/` | 1 |
| Directory: map, filters and the full list | `/peaks/` | 1 |
| Peak pages: turnable 3D model, facts, nearest peaks | `/peaks/<id>/` | 174 |
| Route guides: scroll-driven 3D walk with profile and stops | `/guides/k2/`, `/guides/makra/` | 2 |
| About and credits | `/about/` | 1 |
| Not found | `/404.html` | 1 |

## Run it

Needs Node 20 or later.

```
npm install
npm run dev        # local site at http://localhost:4321 with live reload
npm run check      # checks the peak list and terrain files
npm run build      # writes the finished site to dist/
npm run preview    # serves dist/ to test the build
```

## Deploy (Vercel)

`vercel.json` sets the build, the trailing-slash addresses and the caching rules.

1. From this folder: `npx vercel` for a preview address, `npx vercel --prod` for the live one. The first run asks you to log in and to link a project.
2. When the domain is chosen: add it in the Vercel project's Domains settings, set the environment variable `SITE_URL` (for example `https://peaksofpakistan.com`) and deploy again. That turns on canonical links and the sitemap.

The Vercel Hobby plan is for non-commercial use. The A/B event receiver in `functions/` is for Cloudflare and is not used on Vercel; the test is off, so nothing needs it.

## Deploy (Cloudflare Pages)

1. Push this folder to a GitHub repository.
2. In Cloudflare Pages, create a project from the repository.
3. Build command `npm run build`, output folder `dist`.
4. Add the environment variable `SITE_URL` with the live address (for example `https://example.pk`). Canonical links and `sitemap-index.xml` are produced only when it is set.

`public/_headers` sets long cache times for the scripts and the terrain files.

## Where things live

| Path | What |
|---|---|
| `src/data/peaks.json` | The peak list: id, name, height, position, range, Urdu name |
| `src/data/terrain.json` | Terrain index: the area each model covers, summit position, the height check, and the Makra route |
| `public/terrain/<id>.webp` | Terrain models, one height about every 31 m: heights packed in lossless WebP, metres = (R × 256 + G) / 4. `card/` holds small copies for the featured cards |
| `scripts/terrain.py` | Builds the terrain models from Mapzen elevation tiles and repairs holes, spikes and seams in the source data |
| `scripts/copernicus.py` | Builds K2's model, the K2 base camp trek terrain (`k2-trek`) and its trail from Copernicus GLO-30 data |
| `src/data/guides.ts` | Planned guides, featured peaks, notes for planned guides |
| `src/data/makra.ts` | Makra Peak stops and texts |
| `src/data/k2.ts`, `k2-route.json` | K2 base camp stops, texts and camera positions; the trail |
| `src/components/RouteGuide.astro` | The 3D walk shared by every route guide |
| `scripts/map.py` | Draws the relief behind the interactive map (`public/map/`). Its two boxes must match `src/data/map.ts` |
| `src/components/PeakMap.astro`, `src/scripts/map.ts` | The interactive map: drag, pinch, zoom, range filter and peak cards. Used on the home page and on All peaks |
| `src/scripts/engine.ts` | The shared 3D engine (terrain, lighting, shadows, route, labels, card stills) |
| `src/scripts/*.ts` | Page scripts: home, directory, peak, guide |
| `src/styles/global.css` | All styles; colours and fonts are tokens at the top |

## Adding a peak

1. Add it to `src/data/peaks.json` with a lower-case id.
2. Add its entry to `src/data/terrain.json`, then build its model: `python scripts/terrain.py <tiles folder> --only <id>` and `python scripts/terrain.py <tiles folder> --index`. The tiles folder holds the downloaded Mapzen terrain tiles, which are not part of this project.
3. Run `npm run check`, then `npm run build`.

## Adding a route guide

Copy `src/pages/guides/k2.astro` and `src/data/k2.ts`, and give `RouteGuide` the terrain model, the trail, the stops and the opening camera. Add the id to `GUIDES` in `src/lib/peaks.ts` so links point to the guide, and to the list in `src/data/guides.ts` that marks full guides.

## A/B test: Urdu typeface

**In production now:** Jameel Noori Nastaleeq Kasheeda for the home hero, section headings and peak names (peak pages and the Makra guide card), for every visitor. The test is off: `URDU_FONT_MODE = 'b'` in `src/data/ab.ts`. Set it to `'test'` to split visitors 50/50 again, or `'a'` for Noto only. With the test off no events are recorded and no visitor id is stored.

| Variant | Urdu typeface | Where |
|---|---|---|
| A (control) | Noto Nastaliq Urdu (Google Fonts) | everywhere |
| B | Jameel Noori Nastaleeq Kasheeda | home hero, section headings, peak names and the Makra guide card |

- Each visitor gets A or B at random before the page paints, remembered on their device. Add `?ur=a` or `?ur=b` to any address to force one.
- `/ab/urdu/` (not linked, not indexed) shows every Urdu phrase in both typefaces at each place.
- Jameel Noori is not sent as a font (13 MB). `scripts/urdu-svg.py` draws each phrase as an SVG path into `src/data/urdu-svg.json` (65 KB in total). After changing an Urdu name or heading, run it again on a machine with the font installed: `pip install uharfbuzz fonttools`, then `python scripts/urdu-svg.py`.
- Which places use B is set in `src/data/ab.ts`.

**Events** (`src/scripts/ab.ts`): `ab_exposure` (a page where the variants differ), `ab_click` (hero ticket, featured card, directory peak, guide play, peak-to-guide), `ab_scroll` (50% and 90%) and `ab_engaged` (seconds visible). They go to `window.dataLayer` and, when `PUBLIC_AB_ENDPOINT` is set, to that address. A random visitor id is the only identifier; visitors with Do Not Track or Global Privacy Control on send nothing.

**Collecting results on Cloudflare Pages:**

1. In the Pages project settings, add an Analytics Engine binding named `AB_EVENTS` (dataset `ab_events`).
2. Set the build variable `PUBLIC_AB_ENDPOINT=/api/ab`. `functions/api/ab.ts` receives the events.
3. Query with the Analytics Engine SQL API:

```sql
SELECT blob2 AS variant, blob1 AS event, blob5 AS target, SUM(_sample_interval) AS events
FROM ab_events
WHERE index1 = 'urdu_font' AND timestamp > NOW() - INTERVAL '14' DAY
GROUP BY variant, event, target
ORDER BY variant, event
```

Compare clicks per exposure between A and B. Telling a 5% click rate from 6% needs roughly 8,000 exposures per variant; run the test until both have that many.

**Font licence:** Jameel Noori Nastaleeq is distributed free, but its terms for use on websites are not stated with the font. Confirm them before the site goes live with variant B.

## Before launch

- 20 peaks have a height or position the terrain does not confirm (`npm run check` lists them). Their pages say so.
- Makra Peak: difficulty, best season and permit are still marked "To confirm".
- Choose the site name and domain, then set `SITE_URL`.
- Have someone who knows the Makra route read its guide, and someone who has walked to K2 base camp read that one.
- K2 guide: permit rules for Pakistani citizens and jeep access to Jhola are not confirmed.

## Credits

Elevation: Mapzen terrain tiles (SRTM, GMTED2010, courtesy of the U.S. Geological Survey). Trails: © OpenStreetMap contributors, ODbL. Peak data: Wikidata and Wikipedia. 3D: three.js (MIT).
