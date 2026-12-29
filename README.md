# Peaks of Pakistan

3D route guides and terrain models for the mountains of Pakistan. A static website built with Astro and three.js: no server, no database.

## What is in the first launch

| Page | Address | Count |
|---|---|---|
| Home: 3D hero, featured peaks, map and search | `/` | 1 |
| Directory: map, filters and the full list | `/peaks/` | 1 |
| Peak pages: turnable 3D model, facts, nearest peaks; the 119 peaks without a walk also say why there is none and how to reach the area | `/peaks/<id>/` | 174 |
| Route guides: scroll-driven 3D walk with profile and stops | `/guides/`, `/guides/<id>/` | 14 full guides, 41 walks towards other peaks, and a list |
| Tours from the air, for the peaks without a walk | `/tours/<id>/` | 119 |
| About and credits | `/about/` | 1 |
| Not found | `/404.html` | 1 |

## Run it

Needs Node 22.23 or later.

```
npm install
npm run dev        # local site at http://localhost:4321 with live reload
npm run check      # checks the peak list and terrain files
npm run build      # writes the finished site to dist/
npm run preview    # serves dist/ to test the build
```

## Tests

| Command | What it checks | Needs |
|---|---|---|
| `npm run check` | Peak list, terrain files, guides, walks and stories | nothing |
| `npm test` | Unit tests: helpers and the rules for guides | nothing |
| `npm run test:site` | Every built page: search tags, structured data, sitemap, links, share pictures | a build |
| `npm run test:e2e` | The site in a browser: smoke and regression tests on six devices, and slow networks | a build, Chrome, `npx playwright install webkit` |
| `npm run test:slow` | Only the slow-network tests | a build, Chrome |

The browser tests run against `tests/server.mjs`, which serves `dist/` with Vercel's compression, redirects and headers. Phones and tablets are emulated; iPhone and iPad use Safari's engine.

## Search engines

- `astro.config.mjs` sets the live address: `SITE_URL`, else Vercel's production address, else `https://peaksofpakistan.vercel.app`. Canonical links, share pictures, `robots.txt` and `sitemap-index.xml` follow it.
- `src/layouts/Base.astro` holds the tags every page needs. `src/lib/site.ts` holds the shared structured data.
- Share pictures are in `public/og/`. After changing or adding a guide: `npm run build`, then `npm run og <id>`, then build again.
- Google Search Console: set `GOOGLE_SITE_VERIFICATION` to the code from its HTML tag, deploy, then submit `sitemap-index.xml` there.

## Deploy (Vercel)

`vercel.json` sets the build, the trailing-slash addresses and the caching rules.

1. From this folder: `npx vercel` for a preview address, `npx vercel --prod` for the live one. The first run asks you to log in and to link a project.
2. When the domain is chosen: add it in the Vercel project's Domains settings, and deploy again. Canonical links and the sitemap pick up the new address.

The Vercel Hobby plan is for non-commercial use. The A/B event receiver in `functions/` is for Cloudflare and is not used on Vercel; the test is off, so nothing needs it.

## Deploy (Cloudflare Pages)

1. Push this folder to a GitHub repository.
2. In Cloudflare Pages, create a project from the repository.
3. Build command `npm run build`, output folder `dist`.
4. Add the environment variable `SITE_URL` with the live address (for example `https://example.pk`). Without it, canonical links and the sitemap name the Vercel address.

`public/_headers` sets long cache times for the scripts and the terrain files.

## Where things live

| Path | What |
|---|---|
| `src/data/peaks.json` | The peak list: id, name, height, position, range, Urdu name |
| `src/data/terrain.json` | Terrain index: the area each model covers, summit position, the height check, and the Makra route |
| `public/terrain/<id>.webp` | Terrain models, one height about every 31 m: heights packed in lossless WebP, metres = (R × 256 + G) / 4. `card/` holds small copies for the featured cards |
| `scripts/terrain.py` | Builds the terrain models from Mapzen elevation tiles and repairs holes, spikes and seams in the source data |
| `scripts/copernicus.py` | Builds K2's model, the K2 base camp trek terrain (`k2-trek`) and its trail from Copernicus GLO-30 data |
| `src/data/guides.ts` | Featured peaks and home page labels |
| `src/data/guides/`, `src/data/routes/` | Text and trail of each route guide |
| `src/data/approaches.json`, `src/data/walks.json` | Mapped walks towards the other peaks, or why there is none. Written by `scripts/approaches.py`; do not edit by hand |
| `src/data/regions.json`, `src/data/stories.json` | Travel facts for each area and the story of each peak, with sources |
| `src/data/tours.json` | Flights over the peaks without a walk. Written by `scripts/tours.py`; do not edit by hand |
| `src/lib/tours.ts` | Text and stops of each tour |
| `src/lib/daylight.ts` | The 24-hour light of the guides: sunrise at 6, sunset at 18, then moonlight |
| `src/lib/approach.ts` | Puts those together into guides and peak page text |
| `src/lib/guides.ts` | Guide types, cards and the "Where to next?" picks |
| `src/data/makra.ts` | Makra Peak stops and texts |
| `src/data/k2.ts`, `k2-route.json` | K2 base camp stops, texts and camera positions; the trail |
| `src/components/RouteGuide.astro` | The 3D walk shared by every route guide |
| `scripts/map.py` | Draws the relief behind the interactive map (`public/map/`). Its two boxes must match `src/data/map.ts` |
| `src/components/PeakMap.astro`, `src/scripts/map.ts` | The interactive map: drag, pinch, zoom, range filter and peak cards. Used on the home page and on All peaks |
| `src/scripts/engine.ts` | The shared 3D engine (terrain, lighting, shadows, route, labels, card stills) |
| `src/scripts/ground.ts` | The shader that paints the ground: rock layers, scree, glaciers, snow, forest, fields |
| `src/lib/noise.ts`, `src/lib/ground.ts` | The computed patterns the shader reads, and the rock and ice of each mountain |
| `src/lib/sky.ts` | The HDR sky that lights the ground and shows in water and ice, and the colour grade of the hour |
| `src/scripts/bake.ts` | Works out once, on the graphics card, how much sky every point sees (ambient occlusion) and the soft shadows of the hour |
| `src/scripts/air.ts` | The visible sky, and the snow, ice crystals or dust in the air |
| `src/lib/water.ts`, `src/scripts/mirror.ts` | The real lakes and rivers, and the reflection of the mountains in the largest lake of a model |
| `src/data/water.json`, `src/data/wet.json` | Lake and river outlines from OpenStreetMap. Written by `scripts/water.py <folder>`; do not edit by hand |
| `src/scripts/stage.ts` | Opens a 3D scene: download progress, retries and the message when it cannot load |
| `src/scripts/*.ts` | Page scripts: home, directory, peak, guide |
| `src/styles/global.css` | All styles; colours and fonts are tokens at the top |

## Adding a peak

1. Add it to `src/data/peaks.json` with a lower-case id.
2. Add its entry to `src/data/terrain.json`, then build its model: `python scripts/terrain.py <tiles folder> --only <id>` and `python scripts/terrain.py <tiles folder> --index`. The tiles folder holds the downloaded Mapzen terrain tiles, which are not part of this project.
3. Run `npm run check`, then `npm run build`.

## Adding a route guide

Most guides are data. K2 and Makra came first and have pages of their own.

1. Add the route to `ROUTES` in `scripts/guides.py`, then run it with the folder that holds the OpenStreetMap extracts and Copernicus tiles. It writes `public/terrain/<id>-trek.webp` and `src/data/routes/<id>.json`. Run it again with `--index` to register the terrain.
2. Write `src/data/guides/<id>.json`: stops, facts, trip planning, safety, questions and sources. Every fact needs a source.
3. Add the id to `WRITTEN` in `src/lib/peaks.ts`, so links point to the guide.
4. Run `npm run check` and `npm test`.

A trail follows mapped ways only. If the last part is not mapped, set `guess` in `ROUTES`: that part is drawn dashed, and the guide must explain it. Never draw an invented line on snow or ice.

### Walks towards the other peaks

`python scripts/approaches.py <OpenStreetMap folder> <Natural Earth folder>` looks for the mapped path that gets closest to each peak without a full guide, inside that peak's own terrain model. It draws no walk:

- within 16 km of the Line of Control or the Siachen front line, or within 48 km of the Afghan border
- in Balochistan, where visitors need police permission
- above 5,100 m, or where the nearest mapped path is too short or too far away

The first folder holds Overpass extracts (`way[highway]`, places, camps, passes and viewpoints, with `out tags geom`), one JSON file per area. The second holds `ne_10m_admin_0_boundary_lines_land.json` and `..._disputed_areas.json` from Natural Earth. When a peak gets a full guide, add it to `WRITTEN` and run the script again. Then run `python scripts/tours.py`, which makes a tour from the air for every peak still without a walk. A tour is a straight flight, never a path: nothing is drawn on the ground.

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
- Every guide: permits and fees come from guidebooks and operators, not from an official list. Confirm them before launch, above all Raikot Bridge police checks, access to the Tirich valley and the Shimshal restricted area.
- Choose the domain and add it in Vercel, then submit the sitemap in Google Search Console.
- Have someone who knows the Makra route read its guide, and someone who has walked to K2 base camp read that one.
- K2 guide: permit rules for Pakistani citizens and jeep access to Jhola are not confirmed.

## Credits

Elevation: Mapzen terrain tiles (SRTM, GMTED2010, courtesy of the U.S. Geological Survey). Trails: © OpenStreetMap contributors, ODbL. Peak data: Wikidata and Wikipedia. 3D: three.js (MIT).
