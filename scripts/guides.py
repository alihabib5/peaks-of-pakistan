"""Build the terrain and trail for the route guides from Copernicus GLO-30 heights and OpenStreetMap.

    python scripts/guides.py <source folder> [id ...]

The source folder holds
  dem/N35E074.tif ...   from https://copernicus-dem-30m.s3.amazonaws.com (Copernicus_DSM_COG_10_N35_00_E074_00_DEM ...)
  osm/<id>.json         ways with geometry around each route, from the Overpass API ("out body geom")

Writes public/terrain/<id>-trek.webp and src/data/routes/<id>.json. Then run `python scripts/guides.py <source> --index`
once to refresh src/data/terrain.json. K2 and Makra have their own scripts.

A route follows mapped ways only. Where a hill's last climb is not mapped, "guess" draws the easiest line over the
terrain and the route file marks where that starts, so the site can show it as an estimate.
"""
import heapq, json, math, sys
from collections import defaultdict
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter1d
from dem import Dem, lift, save

ROOT, SRC = Path(__file__).resolve().parent.parent, Path(sys.argv[1])
FOOT = {'path', 'footway', 'track', 'steps', 'bridleway'}
STEP_KM = .06  # finest spacing of route points; long routes use wider steps
MAX_POINTS = 600

# via: points the route passes. box: west, south, east, north. lift: summits raised to their published height.
ROUTES = {
    'nanga': dict(tiles=['N35E074'], box=[74.49, 35.215, 74.70, 35.505], lift=[(35.2392, 74.59, 8126)],
                  via=[(35.4911, 74.5910), (35.4128, 74.5897), (35.3840, 74.5818), (35.3525, 74.5774), (35.3192, 74.5903)]),
    'miranjani': dict(tiles=['N34E073'], box=[73.355, 34.062, 73.455, 34.130], lift=[(34.1051, 73.4072, 2992)],
                      via=[(34.0794, 73.3929), (34.1051, 73.4072)]),
    'mushkpuri': dict(tiles=['N34E073'], box=[73.365, 34.030, 73.460, 34.095], lift=[(34.0615, 73.4303, 2800)],
                      via=[(34.0670, 73.4003), (34.0615, 73.4303)]),
    'pir-chinasi': dict(tiles=['N34E073'], box=[73.455, 34.325, 73.625, 34.440], lift=[],
                        via=[(34.3735, 73.4767), (34.3881, 73.5488), (34.3876, 73.5697), (34.3971, 73.5989)]),
    'tilla-jogian': dict(tiles=['N32E073'], box=[73.385, 32.825, 73.605, 32.985], lift=[(32.8606, 73.4403, 975)],
                         via=[(32.9630, 73.5730), (32.8715557, 73.4407971)], guess=(32.8606, 73.4403)),
    'ganga-choti': dict(tiles=['N34E073'], box=[73.715, 34.040, 73.825, 34.120], lift=[(34.0749, 73.7873, 3045)],
                        via=[(34.0780207, 73.7399281), (34.0868594, 73.7725435)], guess=(34.0749, 73.7873)),
    'musa-ka-musalla': dict(tiles=['N34E073'], box=[73.255, 34.645, 73.405, 34.755], lift=[(34.7155, 73.3611, 4080)],
                            via=[(34.6735, 73.2855), (34.7155, 73.3611)]),
    'rakaposhi': dict(tiles=['N36E074'], box=[74.42, 36.105, 74.64, 36.275], lift=[(36.1425, 74.4892, 7788)],
                      via=[(36.2500, 74.5301), (36.2162, 74.5588), (36.1987, 74.5548)]),
    'rush': dict(tiles=['N36E074'], box=[74.72, 36.11, 74.95, 36.265], lift=[(36.1667, 74.9019, 5098, 60)],
                 via=[(36.2147, 74.7681), (36.1810, 74.8469), (36.1720, 74.8821), (36.1667, 74.9019)]),
    'mingli-sar': dict(tiles=['N36E075'], box=[75.27, 36.37, 75.78, 36.54], lift=[(36.4733, 75.6894, 6050)],
                       via=[(36.4375, 75.3167), (36.4690, 75.5126), (36.4726, 75.6321), (36.4342, 75.6877)]),
    'khosar-gang': dict(tiles=['N35E075'], box=[75.54, 35.50, 75.72, 35.64], lift=[(35.5956, 75.6526, 6046)],
                        via=[(35.5357227, 75.6199284), (35.5807, 75.6219)]),
    'tirich': dict(tiles=['N36E071', 'N36E072'], box=[71.77, 36.215, 72.16, 36.42], lift=[(36.2523, 71.8425, 7708)],
                   via=[(36.3428, 72.1283), (36.3162, 72.0604), (36.3554, 71.8277)]),
}


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.32 * math.cos(math.radians(a[0])))


def shortest(edges, start, end):
    best, prev, heap = {start: 0}, {}, [(0, start)]
    while heap:
        d, n = heapq.heappop(heap)
        if n == end:
            break
        if d > best[n]:
            continue
        for m, w in edges(n):
            if d + w < best.get(m, math.inf):
                best[m], prev[m] = d + w, n
                heapq.heappush(heap, (d + w, m))
    path = [end]
    while path[-1] != start:
        path.append(prev[path[-1]])  # KeyError here means the ways are not connected
    return path[::-1]


def follow(k, via):
    """The shortest way along mapped paths and roads through every point in via."""
    at, links = {}, defaultdict(list)
    for e in json.loads((SRC / f'osm/{k}.json').read_text(encoding='utf-8'))['elements']:
        if e['type'] != 'way':
            continue
        cost = 1 if e['tags']['highway'] in FOOT else 1.02  # a path beats a road of the same length
        for n, g in zip(e['nodes'], e['geometry']):
            at[n] = (g['lat'], g['lon'])
        for a, b in zip(e['nodes'], e['nodes'][1:]):
            d = dist(at[a], at[b]) * cost
            links[a].append((b, d))
            links[b].append((a, d))
    stops = [min(at, key=lambda n: dist(at[n], v)) for v in via]
    out = [stops[0]]
    for a, b in zip(stops, stops[1:]):
        out += shortest(links.__getitem__, a, b)[1:]
    return [at[n] for n in out]


def easiest(dem, a, b):
    """The gentlest line over the terrain from a to b, on a 30 m grid. An estimate, not a trail."""
    pad, n = .008, 1 / 3600
    top, left = max(a[0], b[0]) + pad, min(a[1], b[1]) - pad
    H, W = round((abs(a[0] - b[0]) + 2 * pad) / n), round((abs(a[1] - b[1]) + 2 * pad) / n)
    h = dem.grid([left, top - H * n, left + W * n, top], W + 1, H + 1)
    cell = lambda p: (round((top - p[0]) / n), round((p[1] - left) / n))
    dx = 111320 * math.cos(math.radians(a[0])) * n

    def edges(p):
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                q = (p[0] + i, p[1] + j)
                if (i or j) and 0 <= q[0] <= H and 0 <= q[1] <= W:
                    d = math.hypot(i * 30.9, j * dx)
                    slope = abs(h[q] - h[p]) / d
                    yield q, d * (1 + (slope / .28) ** 2)
    line = np.array([(top - i * n, left + j * n) for i, j in shortest(edges, cell(a), cell(b))])
    line = np.column_stack([gaussian_filter1d(line[:, c], 2, mode='nearest') for c in (0, 1)])
    return [a, *map(tuple, line[1:-1]), b]


def build(k):
    r = ROUTES[k]
    dem, b = Dem(SRC / 'dem', r['tiles']), r['box']
    kx = (b[2] - b[0]) * 111.32 * math.cos(math.radians((b[1] + b[3]) / 2))
    ky = (b[3] - b[1]) * 111.2
    cell = max(.02, max(kx, ky) / 1100)  # km between height points
    W, H = round(kx / cell) + 1, round(ky / cell) + 1
    h = dem.grid(b, W, H)
    for s in r['lift']:
        h, _, raw = lift(h, b, *s)
        print(k, 'summit', s[2], 'terrain read', raw)
    save(ROOT / f'public/terrain/{k}-trek.webp', h)

    pts, guess = follow(k, r['via']), None
    if 'guess' in r:
        guess = sum(map(dist, pts, pts[1:]))
        pts += easiest(dem, pts[-1], r['guess'])[1:]
    p = np.array(pts)
    km = np.r_[0, np.cumsum([dist(u, v) for u, v in zip(pts, pts[1:])])]
    at = np.linspace(0, km[-1], round(km[-1] / max(STEP_KM, km[-1] / MAX_POINTS)) + 1)
    la, lo = np.interp(at, km, p[:, 0]), np.interp(at, km, p[:, 1])
    e = gaussian_filter1d(dem.height(la, lo), 2)
    route = [[round(float((b[3] - y) / (b[3] - b[1]) * (H - 1)), 1), round(float((x - b[0]) / (b[2] - b[0]) * (W - 1)), 1), round(float(z)), round(float(d), 2)]
             for y, x, z, d in zip(la, lo, e, at)]
    out = {'box': b, 'km': round(kx, 1), 'route': route}
    if guess is not None:
        out['guess'] = round(guess, 2)
    path = ROOT / f'src/data/routes/{k}.json'
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(out, separators=(',', ':')), encoding='utf-8')
    print(k, len(route), 'points', out.get('guess', ''), route[0], route[-1], flush=True)


def index():
    f = ROOT / 'src/data/terrain.json'
    meta = json.loads(f.read_text(encoding='utf-8'))
    for k in ROUTES:
        r = json.loads((ROOT / f'src/data/routes/{k}.json').read_text(encoding='utf-8'))
        meta[f'{k}-trek'] = {'b': r['box'], 'km': r['km']}
    f.write_text(json.dumps(meta, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    if '--index' in sys.argv:
        index()
    else:
        for name in sys.argv[2:] or ROUTES:
            build(name)
