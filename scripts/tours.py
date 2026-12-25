"""Tours from the air for the peaks without a walk: a straight flight over each peak's own terrain model.

    python scripts/tours.py

Run it after approaches.py. The flight goes from low ground to the summit and on to the far side. It is a
straight line through the air, never a path: the site does not draw it on the ground. Every number in the
text is measured here from the terrain. Writes src/data/tours.json.
"""
import json, math
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from model import DATA, Model

STEP = .12  # km between points of the flight
NEAREST, FARTHEST, BEYOND = 3.5, 9, 4  # km: how near and far the start may be, and how far to fly past the summit
MARGIN = .05  # share of the model's width kept clear along its edges, where the terrain fades out


def ray(m, top, turn, reach):
    """Ground heights along a straight line from the summit: (row, column, height, km), up to the edge of the model."""
    a, km = math.radians(turn), np.arange(0, reach + STEP / 2, STEP)
    x, z = top[0] + math.sin(a) * km * m.s, top[2] - math.cos(a) * km * m.s
    inside = (np.abs(x) < 6 - 12 * MARGIN) & (np.abs(z) < m.dz / 2 - 12 * MARGIN)
    n = len(km) if inside.all() else int(np.argmin(inside))
    i, j = (z[:n] + m.dz / 2) / m.dz * (m.H - 1), (x[:n] + 6) / 12 * (m.W - 1)
    return np.column_stack([i, j, m.height(i, j), km[:n]]) if n else np.empty((0, 4))


def best_line(m, top, height):
    """The direction with the deepest view: a long way down, the summit in sight, and no higher ground in between."""
    best = None
    for turn in range(0, 360, 10):
        out, far = ray(m, top, turn, FARTHEST), ray(m, top, turn + 180, BEYOND)
        first = int(NEAREST / STEP)
        if len(out) <= first or len(far) < 1.5 / STEP:
            continue
        low = first + int(out[first:, 2].argmin())
        x, y, z = m.world(out[low, 0], out[low, 1])
        seen = m.clear((x, y + .25, z), (top[0], top[1] + .03, top[2])) > -.05
        score = (height - out[low, 2]) / 1000 + seen - max(0, out[:low, 2].max() - height, far[:, 2].max() - height) / 100 + min(len(far) * STEP, 3) / 6
        if best is None or score > best[0]:
            best = score, turn, out[:low + 1], far
    return best[1:]


def camera(m, at, target, last):
    """High behind the stop, tilted so that both the stop and the mountain are in the picture."""
    x, y, z = at
    away, best = math.degrees(math.atan2(x - target[0], -(z - target[2]))), None
    for turn in range(-45, 46, 15):
        for near in (5, 6.5, 8):
            for rise in (.2, .32, .45, .6):
                a, d = math.radians(away + turn), near * m.s
                c = x + math.sin(a) * d, y + rise * d, z - math.cos(a) * d
                inside = abs(c[0]) < 6 and abs(c[2]) < m.dz / 2
                if inside and c[1] - float(m.up(c[2], c[0])) < .25 * m.s:
                    continue
                score = -abs(turn) / 60 - abs(rise - .32) - near / 12 - 5 * (m.clear(c, (x, y + .05 * m.s, z)) < 0)
                score += 1.5 * (m.clear(c, (target[0], target[1] + .03, target[2])) > -.05 * m.s)
                if best is None or score > best[0]:
                    down = math.atan2(y - c[1], d)
                    up = math.atan2(target[1] - c[1], math.hypot(target[0] - c[0], target[2] - c[2]))
                    tilt = down + min(max(up - down, 0) / 2, math.radians(9))
                    best = score, away + turn, d, rise * d, math.tan(tilt) * d + rise * d
    _, a, d, up, aim = best or (0, away, 6 * m.s, 4 * m.s, .5 * m.s)
    a = last + (a - last + 180) % 360 - 180
    return [round(a), round(d, 2), round(up, 2), round(aim, 2)]


def choose_stops(line, summit_km, height):
    """(km, kind, measured values) for each stop."""
    km, h = line[:, 3], line[:, 2]
    end, low = km[-1], h[0]
    stops = [(0, 'start', {'d': round(summit_km, 1), 'drop': round(height - low)})]
    rises = [(np.interp(k + 1, km, h) - g, k) for k, g in zip(km, h) if k <= summit_km - 1]
    if rises:
        up, k = max(rises)
        if up > 60 and k > .3:  # any other kilometre would not be the steepest
            stops.append((k, 'steep', {'up': round(up), 'deg': round(math.degrees(math.atan(up / 1000)))}))
    half = (low + height) / 2
    k = next((k for k, g in zip(km, h) if g >= half), None)
    if k is not None and all(abs(k - q[0]) > summit_km / 6 for q in stops) and summit_km - k > .7:
        stops.append((k, 'half', {}))
    stops.append((summit_km, 'top', {}))
    stops.append((end, 'far', {'drop': round(height - h[-1]), 'd': round(end - summit_km, 1)}))
    return sorted(stops, key=lambda s: s[0])


def tour(m, meta):
    i, j = meta['summit']
    top, height = m.world(i, j), float(m.height(i, j)[0])
    turn, out, far = best_line(m, top, height)
    summit_km = float(out[-1, 3])
    back = out[::-1].copy()
    back[:, 3] = summit_km - back[:, 3]
    onward = far[1:].copy()
    onward[:, 3] += summit_km
    line = np.vstack([back, onward])
    path = [m.world(r[0], r[1]) for r in line]
    opening, look = m.overview(top, path[:len(back)])
    stops, last = [], opening[0]
    for k, kind, values in choose_stops(line, summit_km, height):
        n = int(np.abs(line[:, 3] - k).argmin())
        # at the summit, look on along the flight; from the far side, look back
        view = camera(m, path[n], path[-1] if kind == 'top' else top, last)
        last = view[0]
        stops.append({'k': round(float(line[n, 3]), 2), 'kind': kind, **values, 'c': view})
    route = [[round(float(a), 1), round(float(b), 1), round(float(c)), round(float(d), 2)] for a, b, c, d in line]
    return {'turn': turn, 'top': round(height), 'over': round(max(0, float(line[:, 2].max()) - height)), 'view': opening, 'look': look, 'route': route, 'stops': stops}


def one(job):
    k, meta = job
    return k, tour(Model(k, meta), meta)


def main():
    terrain = json.loads((DATA / 'terrain.json').read_text(encoding='utf-8'))
    approaches = json.loads((DATA / 'approaches.json').read_text(encoding='utf-8'))
    with ProcessPoolExecutor(max_workers=4) as pool:
        out = dict(pool.map(one, [(k, terrain[k]) for k, a in approaches.items() if 'why' in a], chunksize=4))
    for k, t in out.items():
        print(k, t['turn'], f"{t['route'][0][2]} to {t['top']} m, {t['route'][-1][3]} km:", ', '.join(f"{s['kind']} {s['k']}" for s in t['stops']))
    (DATA / 'tours.json').write_text(json.dumps(out, separators=(',', ':')), encoding='utf-8')
    print(len(out), 'tours')


if __name__ == '__main__':
    main()
