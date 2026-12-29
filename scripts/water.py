"""Real lakes and rivers inside the terrain models, from OpenStreetMap.

    python scripts/water.py <folder for the download>

Writes src/data/water.json: the outlines (lon, lat, lon, lat, ...), and for each model which of them it holds, largest first,
and whether it is a river grey with silt. src/data/wet.json lists the models, so that a page without water loads no outlines.
Only water with a name on the map is drawn, so nothing is guessed.
"""
import json, math, subprocess, sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'src' / 'data'
SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
BOX = '34.0,71.0,37.1,77.6'  # the northern mountains
QUERY = f'[out:json][timeout:50];(way["natural"="water"]["name"]({BOX});relation["natural"="water"]["name"]({BOX}););out geom;'
MIN_KM2 = .004  # about 60 by 60 metres: a few points of a model
SLACK_M = 4  # how far a simplified shore may leave the mapped one
SILTY = {'Braldu River'}  # melts straight out of the Baltoro


def download(folder):
    """The map extract, downloaded once. A server that gives up half way still answers, with a remark: that is not kept."""
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / 'water.json'
    for server in [None, *SERVERS]:
        if server:
            subprocess.run(['curl', '-sf', '-m', '60', '-A', 'peaks-build/1.0', '--data-urlencode', f'data={QUERY}', server, '-o', str(file)], check=False)
        try:
            answer = json.loads(file.read_text('utf-8'))
            if answer['elements'] and 'remark' not in answer:
                return answer['elements']
            print('incomplete answer:', answer.get('remark', 'no water at all'))
        except (OSError, ValueError, KeyError):
            if server:
                print('unusable answer from', server)
        file.unlink(missing_ok=True)
    sys.exit('No complete download, so nothing was changed.')


def rings(e):
    if e['type'] == 'way':
        return [e['geometry']]
    return [m['geometry'] for m in e['members'] if m.get('role') == 'outer' and 'geometry' in m and m['geometry'][0] == m['geometry'][-1]]


def flat(ring):
    """Points in metres, near enough for one lake."""
    k = math.cos(math.radians(ring[0]['lat']))
    return [((p['lon'] - ring[0]['lon']) * 111320 * k, (p['lat'] - ring[0]['lat']) * 111200) for p in ring]


def area_km2(ring):
    p = flat(ring)
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2e6


def simplify(ring):
    """Douglas-Peucker: drops points that hardly change the shore."""
    p, keep, todo = flat(ring), {0, len(ring) - 1}, [(0, len(ring) - 1)]
    while todo:
        a, b = todo.pop()
        dx, dy = p[b][0] - p[a][0], p[b][1] - p[a][1]
        size = math.hypot(dx, dy)
        off = [(abs((p[i][0] - p[a][0]) * dy - (p[i][1] - p[a][1]) * dx) / size if size > 1 else math.dist(p[i], p[a]), i) for i in range(a + 1, b)]
        if off and max(off)[0] > SLACK_M:
            i = max(off)[1]
            keep.add(i)
            todo += [(a, i), (i, b)]
    return [ring[i] for i in sorted(keep)]


def main():
    terrain, found, shores = json.loads((DATA / 'terrain.json').read_text('utf-8')), {}, []
    for e in download(Path(sys.argv[1])):
        odd = [m for m in e.get('members', []) if 'geometry' in m and (m.get('role') == 'inner' or m['geometry'][0] != m['geometry'][-1])]
        name = e['tags'].get('name:en') or e['tags']['name']
        for ring in rings(e):
            size = area_km2(ring)
            if size < MIN_KM2:
                continue
            line = [round(v, 5) for p in simplify(ring) for v in (p['lon'], p['lat'])]
            shores.append(line)
            for key, t in terrain.items():
                if key == 'pk' or 'b' not in t:  # the map of the whole country
                    continue
                w, s, east, n = t['b']
                if any(w < x < east and s < y < n for x, y in zip(line[::2], line[1::2])):
                    if odd:
                        print(key, ': relation', e['id'], 'has', len(odd), 'islands or open pieces of shore that are not drawn')
                    found.setdefault(key, []).append((size, name, len(shores) - 1))
    used = sorted({i for v in found.values() for _, _, i in v})
    models = {k: {**({'silt': 1} if any(n in SILTY for _, n, _ in v) else {}), 'shores': [used.index(i) for _, _, i in sorted(v, key=lambda x: -x[0])]} for k, v in sorted(found.items())}
    out = {'shores': [shores[i] for i in used], 'models': models}
    for k, v in found.items():
        if 'silt' in models[k] and len(v) > 1:
            print('check', k, ': one of its waters is silty, so all of them are drawn grey')
    (DATA / 'wet.json').write_text(json.dumps(sorted(found)) + '\n', 'utf-8')
    (DATA / 'water.json').write_text(json.dumps(out, separators=(',', ':')) + '\n', 'utf-8')
    for k, v in sorted(found.items()):
        print(k, [(n.encode('ascii', 'ignore').decode() or '(Urdu)', round(s, 3)) for s, n, _ in v])


main()
