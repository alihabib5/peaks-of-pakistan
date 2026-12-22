"""Rebuild the terrain models in public/terrain at the full detail of the source data.

    pip install numpy scipy pillow
    python scripts/terrain.py <tile cache folder> [part parts]     build models (all, or one share of them)
    python scripts/terrain.py <tile cache folder> --index          then update src/data/terrain.json

Source: Mapzen terrain tiles (terrarium), about 30 m between points. The area each model covers
(b in terrain.json) never changes here. Heights are packed as (R * 256 + G) / 4 metres in lossless WebP.
Tiles missing from the cache folder are fetched from the public elevation-tiles-prod bucket.
"""
import json, math, re, sys, urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, gaussian_filter1d, label, map_coordinates, median_filter
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/terrain'
INDEX = ROOT / 'src/data/terrain.json'
CACHE = Path(sys.argv[1])
META = json.loads(INDEX.read_text(encoding='utf-8'))
FEATURED = set(re.findall(r"'([a-z0-9-]+)'", re.search(r'FEATURED[^=]*=\s*\[(.*?)\]', (ROOT / 'src/data/guides.ts').read_text(encoding='utf-8'), re.S).group(1)))
CARD = 320
# Extra repair where the radar source has large holes: metres around the summit to refill where it is implausibly steep.
WEAK = {'k2': 1900}


def size(m):
    """Grid points per side: one per 31 m, and never fewer than 512."""
    return int(np.clip(round(m['km'] * 1000 / 31.25 / 32) * 32, 512, 896))


def tile(z, x, y):
    f = CACHE / f'{z}_{x}_{y}.png'
    if not f.exists():
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        f.write_bytes(urllib.request.urlopen(url, timeout=20).read())
    p = np.asarray(Image.open(f).convert('RGB')).astype(float)
    return p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


def crop(b, z, n):
    w, s, e, t = b
    scale = 256 * 2 ** z
    X = (np.linspace(w, e, n) + 180) / 360 * scale
    Y = (1 - np.arcsinh(np.tan(np.radians(np.linspace(t, s, n)))) / math.pi) / 2 * scale
    x0, x1, y0, y1 = (int(v) // 256 for v in (X[0], X[-1], Y[0], Y[-1]))
    M = np.block([[tile(z, x, y) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])
    gy, gx = np.meshgrid(Y - y0 * 256 - .5, X - x0 * 256 - .5, indexing='ij')
    return map_coordinates(M, [gy, gx], order=3, mode='nearest')


def unseam(h):
    """Spread the straight one-line steps left where source surveys meet, keeping the detail on both sides."""
    d = np.median(np.diff(h, axis=0), 1)
    e = d - median_filter(d, 15)
    hit = np.abs(e) > max(4.5, 7 * np.median(np.abs(e)))
    if not hit.any():
        return h
    e = np.where(binary_dilation(hit, iterations=1), e, 0)
    off = np.concatenate([[0], np.cumsum(e)])
    return h + (gaussian_filter1d(off, 14, mode='nearest') - off)[:, None]


def repair(h, cell, weak=0, at=(0, 0)):
    """Fill data glitches (spikes, pits and false walls on steep faces) from their surroundings,
    and calm speckle on flat ground. Real ridges and gullies stay as measured."""
    h = unseam(unseam(h).T).T
    d = np.abs(h - median_filter(h, 5))
    gy, gx = np.gradient(h, cell)
    bad = (d > max(70, cell * 2.6)) | ((np.hypot(gx, gy) > 2.8) & (d > 28))
    if bad.any():
        bad = binary_dilation(bad, iterations=5)
    if weak:
        yy, xx = np.mgrid[:h.shape[0], :h.shape[1]]
        near = np.hypot(yy - at[0], xx - at[1]) * cell < weak
        bad |= binary_dilation(near & (np.hypot(*np.gradient(gaussian_filter(h, 1), cell)) > 1.75), iterations=5)
    if bad.any():
        bad[[0, -1], :] = bad[:, [0, -1]] = False
        lab, k = label(bad)
        for q in range(1, k + 1):  # keep each area's high point, so a summit inside a glitch survives
            a = np.where(lab == q, h - 4 * d, -1e9)
            t = np.unravel_index(a.argmax(), a.shape) if k < 40 else None
            if t:
                bad[t] = False
        idx = -np.ones(h.shape, int)
        idx[bad] = np.arange(bad.sum())
        ys, xs = np.nonzero(bad)
        m, rhs, r, c = len(ys), np.zeros(len(ys)), [], []
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            n = idx[ys + dy, xs + dx]
            inside = n >= 0
            r.append(np.arange(m)[inside]); c.append(n[inside])
            rhs += np.where(inside, 0, h[ys + dy, xs + dx])
        r, c = np.concatenate(r), np.concatenate(c)
        A = diags(np.full(m, 4.0)) - coo_matrix((np.ones(len(r)), (r, c)), shape=(m, m))
        fill = h.copy()
        fill[bad] = spsolve(A.tocsc(), rhs)
        h = np.where(bad, .8 * fill + .2 * gaussian_filter(h, 3), h)
        soft = gaussian_filter(h, 1)
        h = np.where(binary_dilation(bad, iterations=1), soft, h)
    s = gaussian_filter(h, 1.6)
    gy, gx = np.gradient(s, cell)
    flat = np.clip(1 - (np.hypot(gx, gy) - .12) / .25, 0, 1) * .85
    return h * (1 - flat) + s * flat


def save(path, h):
    v = np.clip(np.round(h) * 4, 0, 65535).astype(np.uint16)
    Image.fromarray(np.dstack([v >> 8, v & 255, 0 * v]).astype(np.uint8)).save(path, 'WEBP', lossless=True, quality=80, method=5, exact=True)


def build(k):
    m, n = META[k], size(META[k])
    cell = m['km'] * 1000 / n
    # summit: the highest point near the one already indexed
    old = m['n']
    i, j = (round(v / (old - 1) * (n - 1)) for v in m['summit'])
    h = repair(crop(m['b'], 12 if m['km'] > 12 else 13, n), cell, WEAK.get(k, 0), (i, j))
    r = int(450 / cell) + 1
    a, b = max(0, i - r), max(0, j - r)
    w = h[a:i + r + 1, b:j + r + 1]
    di = np.unravel_index(w.argmax(), w.shape)
    si, sj = a + int(di[0]), b + int(di[1])
    top = float(h[si, sj])
    if m.get('ok') is not False:  # raise to the published height, only where the terrain agrees with it
        yy, xx = np.mgrid[:n, :n]
        h = h + (m['pub'] - top) * np.exp(-np.hypot(yy - si, xx - sj) * cell / 260)
    save(OUT / f'{k}.webp', h)
    if k in FEATURED:
        (OUT / 'card').mkdir(exist_ok=True)
        q = np.linspace(0, n - 1, CARD)
        gy, gx = np.meshgrid(q, q, indexing='ij')
        save(OUT / 'card' / f'{k}.webp', map_coordinates(gaussian_filter(h, n / CARD * .3), [gy, gx], order=1))
    return dict(n=n, summit=[si, sj], top=round(top), old=old)


keys = [k for k, m in META.items() if 'summit' in m]
notes = CACHE / 'built'
notes.mkdir(exist_ok=True)
if '--index' in sys.argv:
    for k in keys:
        r, m = json.loads((notes / f'{k}.json').read_text()), META[k]
        f = (r['n'] - 1) / (m['n'] - 1)
        if 'route' in m:
            m['route'] = [[round(p[0] * f, 2), round(p[1] * f, 2), *p[2:]] for p in m['route']]
        m['n'], m['summit'] = r['n'], r['summit']
    INDEX.write_text(json.dumps(META, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    print('index updated', len(keys))
else:
    only = sys.argv[2:3] == ['--only']
    part, parts = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 and not only else (0, 1)
    todo = sys.argv[3:] if only else keys[part::parts]
    for k in todo:
        r = build(k)
        (notes / f'{k}.json').write_text(json.dumps(r))
        print(k, r, (OUT / f'{k}.webp').stat().st_size // 1024, 'KB', flush=True)
