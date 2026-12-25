"""Trace the best mapped walk towards every peak that has no hand-written guide.

    python scripts/approaches.py <folder of OpenStreetMap extracts> <folder with the Natural Earth border files>

Writes src/data/walks.json (ids of the peaks with a walk) and src/data/approaches.json: for peaks with a real mapped path, the trail, its stops and a camera for each stop; for the
others, why there is no walk. Trails follow mapped ways only and stay inside the peak's own terrain model. No walk is drawn, and no walk leads:
  - inside zones that published trekking rules close: 48 km from the Afghan border, 16 km from the Line of Control
  - in Balochistan, where travel needs police permission
  - where the nearest mapped path is short or far from the mountain
Trails also stop at 5,100 m: mapped lines above that are climbing routes on ice, not walks.
"""
import heapq, json, math, sys, unicodedata
from collections import defaultdict
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

ROOT, OSM, BORDERS = Path(__file__).resolve().parent.parent, Path(sys.argv[1]), Path(sys.argv[2])
DATA = ROOT / 'src/data'
FOOT = {'path', 'footway', 'track', 'steps', 'bridleway'}
BIG_ROADS = {'motorway', 'trunk', 'primary', 'secondary'}  # nobody should walk along these
SETTLED = {'village', 'hamlet', 'town'}
AFGHAN_KM, LOC_KM = 48, 16
MIN_WALK, MAX_WALK, MAX_GAP = 2.2, 25, 9  # km
POINT_KM = .06
MAX_HEIGHT = 5100  # m
CARD = 320  # points along each side of a card's terrain
LOW_HILL = 2500  # m: below this a walk is only useful when it nearly reaches the top
# The ground position line beyond the mapped Line of Control, through the summits it is reported to cross.
SIACHEN = [[77.01, 35.01], [77.07, 35.18], [76.85, 35.40], [76.80, 35.52], [76.76, 35.66]]
# West of that line but reached only through the same military area, or with a summit on it.
CLOSED = {'dansam', 'singhi-kangri', 'link-sar'}
# Travel facts are written per region (src/data/regions.json). A walk belongs to the region nearest to its middle.
REGIONS = {
    'baltoro': (35.73, 76.35), 'hushe': (35.47, 76.38), 'biafo': (35.90, 75.75), 'hispar': (36.14, 75.15), 'shimshal': (36.42, 75.33),
    'passu': (36.50, 74.85), 'hunza': (36.35, 74.68), 'nagar': (36.18, 74.70), 'rupal': (35.20, 74.58), 'raikot': (35.37, 74.58), 'bagrot': (35.98, 74.55),
    'haramosh': (35.83, 74.85), 'naltar': (36.18, 74.17), 'kaghan': (34.82, 73.72), 'soon': (32.55, 71.95), 'potohar': (33.0, 72.9), 'bagh': (34.02, 73.80),
    'booni': (36.20, 72.35), 'swat': (35.55, 72.65), 'shigar': (35.60, 75.75),
}


# Names as trekkers and this site's other guides write them.
SPELLING = {
    'Gore I': 'Goro I', 'Gore II': 'Goro II', 'Paju': 'Paiju', 'Khorbutse Camp': 'Khoburtse', 'Behal Campsite': 'Beyal camp', 'Shigiri Camp': 'Shaigiri camp',
    'Latbo Camp': 'Latobah camp', 'Nanga Parbat Basecamp Rupal valley': 'Nanga Parbat base camp', 'Herrligkoffer Base Camp': 'Herrligkoffer base camp',
    'Broad Peak Base Camp': 'Broad Peak base camp', 'K2 Base Camp': 'K2 base camp', 'Upper shani huts scarce water': 'Upper Shani huts',
    'Beautiful camp - no water': 'Beautiful camp', 'Lakeside camp space': 'Lakeside camp', 'Viewpoint at 4.122 m.': 'Viewpoint', 'Fairy point': 'Fairy Point', 'Amb Shareef': 'Amb Sharif',
    'Mazeno Pass Campsite': 'Mazeno Pass camp', 'Golong Camp': 'Golong camp',
}

# Peaks whose nearest region is the wrong side of the mountain. None: we have no checked travel facts for the area.
REGION_OF = {
    'batura-sar': 'passu', 'passu-sar': 'passu', 'karun-kuh': 'shimshal', 'lupghar-sar': 'shimshal', 'momhil-sar': 'shimshal', 'spantik': 'nagar',
    'dofana': None, 'paraber-peak': None,
}


def plain(name):
    """A name in plain Latin letters, or '' when it has none."""
    name = unicodedata.normalize('NFKD', SPELLING.get(name, name))
    name = ''.join(c for c in name if not unicodedata.combining(c))
    return name if name.replace('’', '').isascii() else ''


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.32 * math.cos(math.radians(a[0])))


def line_dist(p, line):
    """Distance in km from (lat, lon) to a line of [lon, lat] points."""
    k, best = 111.32 * math.cos(math.radians(p[0])), math.inf
    for a, b in zip(line, line[1:]):
        ax, ay, bx, by = (a[0] - p[1]) * k, (a[1] - p[0]) * 111.2, (b[0] - p[1]) * k, (b[1] - p[0]) * 111.2
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) or 1)))
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def borders():
    afghan, control = [], [SIACHEN]
    for name in ('land', 'disputed_areas'):
        for f in json.loads((BORDERS / f'ne_10m_admin_0_boundary_lines_{name}.json').read_text(encoding='utf-8'))['features']:
            p = {k.lower(): v or '' for k, v in f['properties'].items() if isinstance(v, (str, type(None)))}
            sides, g = {p.get('adm0_left', ''), p.get('adm0_right', '')}, f['geometry']
            lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
            if sides == {'Afghanistan', 'Pakistan'}:
                afghan += lines
            elif sides == {'India', 'Pakistan'}:
                control += lines
    return afghan, control


def load():
    links, road, names = defaultdict(dict), {}, {}
    for f in OSM.glob('*.json'):
        for e in json.loads(f.read_text(encoding='utf-8'))['elements']:
            t = e.get('tags', {})
            if e['type'] == 'way':
                if t['highway'] in BIG_ROADS:
                    continue
                g = [(round(q['lat'], 7), round(q['lon'], 7)) for q in e['geometry']]
                for a, b in zip(g, g[1:]):
                    links[a][b] = links[b][a] = dist(a, b)
                    for n in (a, b):
                        road[n] = road.get(n, False) or t['highway'] not in FOOT
            elif t.get('name:en') or t.get('name'):
                kind = t.get('place') or t.get('tourism') or t.get('natural') or 'saddle'
                name = plain((t.get('name:en') or t['name']).split(';')[0].strip())
                if name:
                    names[(e['lat'], e['lon'])] = (name, kind)
    return links, road, names


def spread(links, inside, start):
    far, prev, heap = {start: 0}, {}, [(0, start)]
    while heap:
        d, n = heapq.heappop(heap)
        if d > far[n]:
            continue
        for m, w in links[n].items():
            if m in inside and d + w < far.get(m, math.inf):
                far[m], prev[m] = d + w, n
                heapq.heappush(heap, (d + w, m))
    return far, prev


def valley_end(model, far):
    """Where the paths enter the model from below: the lowest point within a long day or two of the end."""
    at = [n for n, d in far.items() if MIN_WALK <= d <= MAX_WALK]
    return at[int(np.argmin(model.height(*model.grid(*np.array(at).T))))]


def forbidden(at, lines, limit):
    """A test for points closer than `limit` km to any of the lines, using only the parts of them near the model."""
    reach = limit + 25
    parts = [(a, b) for l in lines for a, b in zip(l, l[1:]) if line_dist(at, (a, b)) < reach]
    return lambda n: any(line_dist(n, part) < limit for part in parts)


def trace(links, road, names, model, summit, closed):
    """The walk that ends closest to the summit: its points, end to start distances and the settled place it starts from."""
    pad, box = .004, model.b
    inside = {n for n in links if box[1] + pad < n[0] < box[3] - pad and box[0] + pad < n[1] < box[2] - pad}
    order = list(inside)
    if order:
        i, j = model.grid(*np.array(order).T)
        high = {n for n, h in zip(order, model.height(i, j)) if h >= MAX_HEIGHT}
        shut = {n for n in inside if closed(n)}
        inside -= high | shut
    else:
        return None
    left, best = set(inside), None
    while left:
        end = next(iter(left))
        far, _ = spread(links, inside, end)
        left -= far.keys()
        if max(far.values()) < MIN_WALK / 2:
            continue
        end = min(far, key=lambda n: dist(n, summit))
        far, prev = spread(links, inside, end)
        if max(far.values()) >= MIN_WALK and (best is None or dist(end, summit) < best[0]):
            best = dist(end, summit), end, far, prev
    if not best:
        return None
    gap, end, far, prev = best
    places = []
    for at, (name, kind) in names.items():
        near = min((n for n in far if abs(n[0] - at[0]) < .006 and abs(n[1] - at[1]) < .007), key=lambda n: dist(n, at), default=None)
        if near and dist(near, at) < .6:
            places.append((far[near], name, kind, near))
    homes = sorted((p for p in places if p[2] in SETTLED and MIN_WALK <= p[0] <= MAX_WALK), key=lambda p: p[0])
    roads = [n for n, d in far.items() if road[n] and MIN_WALK <= d <= MAX_WALK]
    start = homes[0][3] if homes else min(roads, key=far.get) if roads else valley_end(model, far)
    path = [start]
    while path[-1] != end:
        path.append(prev[path[-1]])
    on = path[::2] + [end]
    named = [(far[start] - d, name, kind) for d, name, kind, n in places if min(dist(n, q) for q in on) < .35 and d <= far[start]]
    nearer = lambda ns: any(dist(n, summit) < gap - .3 for n in ns)
    on_path, seen, heap = set(path[:-1]), {end: 0}, [(0, end)]
    while heap and max(seen.values()) < 1:
        d, n = heapq.heappop(heap)
        for m, w in links[n].items():
            if m not in on_path and d + w < seen.get(m, math.inf):
                seen[m] = d + w
                heapq.heappush(heap, (d + w, m))
    stop = 'closed' if nearer(shut) else 'high' if nearer(high) else 'onward' if max(seen.values()) >= 1 else 'end'
    return {'stop': stop, 'gap': gap, 'km': far[start], 'path': path, 'named': sorted(named), 'home': bool(homes), 'road': round(sum(road[n] for n in path) / len(path), 2)}


class Model:
    """A peak's terrain in the 3D engine's own units: 12 wide, heights to scale."""

    def __init__(self, k, meta):
        v = np.asarray(Image.open(ROOT / f'public/terrain/{k}.webp').convert('RGB')).astype(float)
        self.h, self.b = (v[..., 0] * 256 + v[..., 1]) / 4, meta['b']
        self.H, self.W = self.h.shape
        b = self.b
        self.s = 12 / ((b[2] - b[0]) * 111.32 * math.cos(math.radians((b[1] + b[3]) / 2)))
        self.dz, self.low = 12 * (b[3] - b[1]) * 111.2 * self.s / 12, self.h.min()

    def card(self, k):
        """The small copy that guide cards are drawn from, the same as scripts/terrain.py makes for featured peaks."""
        path = ROOT / f'public/terrain/card/{k}.webp'
        if path.exists():
            return
        at = np.meshgrid(np.linspace(0, self.H - 1, CARD), np.linspace(0, self.W - 1, CARD), indexing='ij')
        small = map_coordinates(gaussian_filter(self.h, self.H / CARD * .3), at, order=1)
        v = np.clip(np.round(small) * 4, 0, 65535).astype(np.uint16)
        Image.fromarray(np.dstack([v >> 8, v & 255, 0 * v]).astype(np.uint8)).save(path, 'WEBP', lossless=True, quality=80, method=5, exact=True)

    def grid(self, la, lo):
        b = self.b
        return (b[3] - la) / (b[3] - b[1]) * (self.H - 1), (lo - b[0]) / (b[2] - b[0]) * (self.W - 1)

    def height(self, i, j):
        return map_coordinates(self.h, [np.atleast_1d(i), np.atleast_1d(j)], order=1, mode='nearest')

    def world(self, i, j):
        return j / (self.W - 1) * 12 - 6, float(self.up(i / (self.H - 1) * self.dz - self.dz / 2, j / (self.W - 1) * 12 - 6)), i / (self.H - 1) * self.dz - self.dz / 2

    def up(self, z, x):
        return ((self.height((np.asarray(z) + self.dz / 2) / self.dz * (self.H - 1), (np.asarray(x) + 6) / 12 * (self.W - 1)) - self.low) * self.s / 1000).squeeze()

    def clear(self, a, b):
        t = np.linspace(.03, .97, 70)
        x, y, z = (a[c] + (b[c] - a[c]) * t for c in range(3))
        return float((y - self.up(z, x)).min())

    def camera(self, at, target, last):
        """Behind the walker, looking at the mountain, with both in clear view and no big swing from the last camera."""
        x, y, z = at
        away, best = math.degrees(math.atan2(x - target[0], -(z - target[2]))), None
        for turn in range(-60, 61, 15):
            for near in (3.2, 4.6):
                for rise in (.3, .45, .62):
                    a, d = math.radians(away + turn), near * self.s
                    c = x + math.sin(a) * d, y + rise * d, z - math.cos(a) * d
                    if not (-6 < c[0] < 6 and abs(c[2]) < self.dz / 2) or c[1] - float(self.up(c[2], c[0])) < .12 * self.s:
                        continue
                    score = -abs(turn) / 60 - abs(rise - .4) - 5 * (self.clear(c, (x, y + .05 * self.s, z)) < 0)
                    score += 1.5 * (self.clear(c, (target[0], target[1] + .03, target[2])) > -.05 * self.s)
                    if best is None or score > best[0]:
                        best = score, away + turn, d, rise * d
        _, a, d, up = best or (0, away, 4 * self.s, 3 * self.s)
        a = last + (a - last + 180) % 360 - 180 if last is not None else a
        return [round(a), round(d, 2), round(up, 2), round(.35 * self.s, 2)]


    def overview(self, top, path):
        """The opening view: from the walk's side of the mountain, with the summit and as much of the trail as possible in sight."""
        mid = path[len(path) // 2]
        look = [.55 * top[0] + .45 * mid[0], .48 * top[1], .55 * top[2] + .45 * mid[2]]
        away, best = math.degrees(math.atan2(mid[0] - top[0], -(mid[2] - top[2]))), None
        for turn in range(-75, 76, 15):
            for d, up in ((7, 2.6), (7, 3.6), (8.5, 3.4), (8.5, 4.6)):
                a = math.radians(away + turn)
                c = look[0] + math.sin(a) * d, look[1] + up, look[2] - math.cos(a) * d
                if -6 < c[0] < 6 and abs(c[2]) < self.dz / 2 and c[1] - float(self.up(c[2], c[0])) < .5:
                    continue
                seen = np.mean([self.clear(c, (x, y + .05, z)) > -.03 for x, y, z in path[::max(1, len(path) // 12)]])
                score = 2 * (self.clear(c, (top[0], top[1] + .03, top[2])) > -.05) + 1.5 * seen - abs(turn) / 90 - up / 12
                if best is None or score > best[0]:
                    best = score, away + turn, d, up
        _, a, d, up = best
        return [round(a), d, up], [round(v, 2) for v in look]


def choose_stops(route, named):
    """Named places first, then the steepest kilometre, then even spacing: four to seven stops, start and end included."""
    km, stops = route[-1][3], {0: ('start', ''), route[-1][3]: ('end', '')}
    far_enough = lambda k, gap: all(abs(k - q) >= gap for q in stops)
    order = {'camp_site': 0, 'alpine_hut': 0, 'village': 1, 'hamlet': 1, 'town': 1, 'saddle': 1, 'locality': 2, 'viewpoint': 2}
    for k, name, kind in sorted((n for n in named if n[2] in order), key=lambda n: order[n[2]]):
        if len(stops) < 7 and far_enough(k, max(.6, km / 12)):
            stops[k] = (kind, name)
    span = min(1, km / 4)
    climb = [(np.interp(r[3] + span, [q[3] for q in route], [q[2] for q in route]) - r[2], r[3]) for r in route if r[3] + span <= km]
    gain, k = max(climb)
    if len(stops) < 6 and gain > 60 and far_enough(k, km / 12):
        stops[k] = ('steep', f'{round(gain / 10) * 10}|{span:.1f}')
    while len(stops) < 4:
        ks = sorted(stops)
        a, b = max(zip(ks, ks[1:]), key=lambda p: p[1] - p[0])
        stops[(a + b) / 2] = ('mid', '')
    return sorted(stops.items())


def guide(m, peak, walk):
    p = np.array(walk['path'])
    km = np.r_[0, np.cumsum([dist(a, b) for a, b in zip(walk['path'], walk['path'][1:])])]
    keep = np.r_[True, np.diff(km) > 1e-6]
    p, km = p[keep], km[keep]
    at = np.linspace(0, km[-1], max(20, min(260, round(km[-1] / POINT_KM))))
    i, j = m.grid(np.interp(at, km, p[:, 0]), np.interp(at, km, p[:, 1]))
    e = gaussian_filter1d(m.height(i, j), 2)
    route = [[round(float(a), 1), round(float(b), 1), round(float(c)), round(float(d), 2)] for a, b, c, d in zip(i, j, e, at)]
    top = m.world(*m.grid(peak['la'], peak['lo']))
    stops, (opening, look) = [], m.overview(top, [m.world(r[0], r[1]) for r in route])
    last = opening[0]
    for q, (kind, name) in choose_stops(route, walk['named']):
        r = min(route, key=lambda r: abs(r[3] - q))
        camera = m.camera(m.world(r[0], r[1]), top, last)
        last = camera[0]
        here = np.interp(r[3], km, p[:, 0]), np.interp(r[3], km, p[:, 1])
        stops.append({'k': r[3], 'kind': kind, 'name': name, 'd': round(dist(here, (peak['la'], peak['lo'])), 1), 'c': camera})
    begin = next((n for d, n, kind in walk['named'] if d < .7 and (kind in SETTLED or not walk['home'])), '')
    middle = walk['path'][len(walk['path']) // 2]
    region = REGION_OF.get(peak['id']) or min(REGIONS, key=lambda r: dist(REGIONS[r], middle))
    return {'region': region, 'stop': walk['stop'], 'gap': round(walk['gap'], 1), 'from': begin, 'road': walk['road'], 'view': opening, 'look': look, 'route': route, 'stops': stops}


def main():
    peaks = json.loads((DATA / 'peaks.json').read_text(encoding='utf-8'))
    terrain = json.loads((DATA / 'terrain.json').read_text(encoding='utf-8'))
    written = {f.stem for f in (DATA / 'guides').glob('*.json')} | {'k2', 'makra'}
    (afghan, control), (links, road, names) = borders(), load()
    out = {}
    for p in peaks:
        k, at = p['id'], (p['la'], p['lo'])
        if k in written:
            continue
        home = min(((dist(at, q), n[0]) for q, n in names.items() if n[1] in SETTLED), default=None)
        base = {'near': [home[1], round(home[0])]} if home and home[0] < 40 else {}
        loc, kabul = (min(line_dist(at, l) for l in lines) for lines in (control, afghan))
        area = REGION_OF[k] if k in REGION_OF else min(REGIONS, key=lambda r: dist(REGIONS[r], at))
        near_lines = [forbidden(at, lines, km) for lines, km, d in ((control, LOC_KM, loc), (afghan, AFGHAN_KM, kabul)) if d < km + 25]
        if k in CLOSED or loc < LOC_KM:
            out[k] = {'why': 'control', 'region': area, 'km': round(loc), **base}
        elif p['g'] == 'South and west' and p['la'] < 32.2:
            out[k] = {'why': 'permission', **base}
        elif kabul < AFGHAN_KM:
            out[k] = {'why': 'afghan', 'region': area, 'km': round(kabul), **base}
        else:
            m = Model(k, terrain[k])
            walk = trace(links, road, names, m, at, lambda n: any(f(n) for f in near_lines)) if area else None
            found = guide(m, p, walk) if walk and walk['gap'] <= (MAX_GAP if p['e'] > LOW_HILL else 1.5) and (walk['km'] >= 3 or walk['gap'] < 5) else None
            if found and found['route'][-1][2] > found['route'][0][2]:
                # how near the trail itself comes to each line, for the tests; None when the peak is far from it
                clear = [round(min(line_dist(n, l) for n in walk['path'][::4] for l in lines), 1) if d < km + 25 else None for lines, km, d in ((control, LOC_KM, loc), (afghan, AFGHAN_KM, kabul))]
                out[k] = {**base, **found, 'clear': clear}
                m.card(k)
            else:
                out[k] = {'why': 'unmapped', **({'region': area} if area else {}), **base}
        o = out[k]
        print(k, o.get('why') or f"{o['region']}, {o['route'][-1][3]} km, up to {max(r[2] for r in o['route'])} m, ends {o['gap']} km away ({o['stop']}): " + ', '.join(s['name'] or s['kind'] for s in o['stops']), flush=True)
    (DATA / 'walks.json').write_text(json.dumps([k for k, o in out.items() if 'route' in o]), encoding='utf-8')
    (DATA / 'approaches.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(sum('route' in o for o in out.values()), 'walks,', sum('why' in o for o in out.values()), 'without')


main()
