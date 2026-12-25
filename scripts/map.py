"""Draw the relief behind the interactive map: public/map/pakistan.webp and the sharper public/map/north.webp.

    pip install numpy scipy pillow
    python scripts/map.py <tile cache folder>

Source: Mapzen terrain tiles (terrarium). Tiles missing from the cache are fetched from the public
elevation-tiles-prod bucket. The two boxes below must match src/data/map.ts. No borders are drawn.
"""
import math, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/map'
CACHE = Path(sys.argv[1])
#        west, south, east, north, tile zoom, pixels wide, quality
SHEETS = {'pakistan': (60.6, 23.6, 77.9, 37.2, 8, 2000, 72), 'north': (70.9, 33.3, 77.9, 37.2, 9, 2400, 50)}
ASPECT = math.cos(math.radians(30.4))  # one scale for the whole map

# height m -> colour: pine plains, olive hills, sand, cream snow
STEPS = [0, 250, 900, 2000, 3200, 4400, 5600, 7500]
COLS = np.array([[17, 58, 50], [22, 70, 59], [44, 94, 74], [98, 122, 86], [168, 152, 108], [214, 194, 154], [240, 228, 204], [255, 250, 240]], float)
SEA = [13, 36, 54]


def tile(k):
    z, x, y = k
    f = CACHE / f'{z}_{x}_{y}.png'
    if not f.exists():
        f.write_bytes(urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', timeout=20).read())
    p = np.asarray(Image.open(f).convert('RGB')).astype(float)
    return p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


def sheet(name, w, s, e, t, z, W, q):
    H = round(W / ((e - w) * ASPECT / (t - s)))
    scale = 256 * 2 ** z
    X = (np.linspace(w, e, W) + 180) / 360 * scale
    Y = (1 - np.arcsinh(np.tan(np.radians(np.linspace(t, s, H)))) / math.pi) / 2 * scale
    x0, x1, y0, y1 = (int(v) // 256 for v in (X[0], X[-1], Y[0], Y[-1]))
    keys = [(z, x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    with ThreadPoolExecutor(16) as pool:
        tiles = list(pool.map(tile, keys))
    n = x1 - x0 + 1
    M = np.block([tiles[i:i + n] for i in range(0, len(tiles), n)])
    gy, gx = np.meshgrid(Y - y0 * 256 - .5, X - x0 * 256 - .5, indexing='ij')
    h = map_coordinates(M, [gy, gx], order=1, mode='nearest')
    dy, dx = np.gradient(h, (t - s) * 111200 / H)
    az, al = math.radians(315), math.radians(45)
    slope, aspect = np.arctan((5 if name == 'pakistan' else 2.6) * np.hypot(dx, dy)), np.arctan2(-dx, dy)
    shade = np.clip(np.sin(al) * np.cos(slope) + np.cos(al) * np.sin(slope) * np.cos(az - aspect), 0, 1) / .7071
    rgb = np.dstack([np.interp(h, STEPS, COLS[:, k]) for k in range(3)]) * np.clip(.4 + .6 * shade, 0, 1.12)[..., None]
    rgb[h <= .5] = SEA
    OUT.mkdir(exist_ok=True)
    f = OUT / f'{name}.webp'
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(f, quality=q, method=5)
    print(name, W, H, f.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    for name, args in SHEETS.items():
        sheet(name, *args)
