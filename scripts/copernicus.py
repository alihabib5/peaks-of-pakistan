"""Build K2's terrain model and the K2 base camp trek (terrain and trail) from Copernicus GLO-30 elevation data.

    python scripts/copernicus.py <source folder>

The source folder holds
  dem/N35E075.tif, dem/N35E076.tif   from https://copernicus-dem-30m.s3.amazonaws.com (Copernicus_DSM_COG_10_N35_00_E075_00_DEM ...)
  route-all.json                     the trail as [lat, lon] points, from OpenStreetMap relation 21993817

Writes public/terrain/k2.webp, card/k2.webp, k2-trek.webp, src/data/k2-route.json and both entries in src/data/terrain.json.
Mapzen's tiles have holes on K2's south face, which is why these models use Copernicus instead.
"""
import json, struct, sys, zlib
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

ROOT, SRC = Path(__file__).resolve().parent.parent, Path(sys.argv[1])
OUT, INDEX = ROOT / 'public/terrain', ROOT / 'src/data/terrain.json'


def geotiff(f):
    """Read a Copernicus tile: float32, deflate, floating-point predictor."""
    b = f.read_bytes()
    at, n = struct.unpack('<I', b[4:8])[0], 0
    n = struct.unpack('<H', b[at:at + 2])[0]
    size, code, tag = {3: 2, 4: 4}, {3: 'H', 4: 'I'}, {}
    for i in range(n):
        t, ty, c, v = struct.unpack('<HHI4s', b[at + 2 + i * 12:at + 14 + i * 12])
        if ty in size:
            length = size[ty] * c
            raw = v[:length] if length <= 4 else b[struct.unpack('<I', v)[0]:][:length]
            tag[t] = struct.unpack(f'<{c}{code[ty]}', raw)
    assert tag[259][0] == 8 and tag[317][0] == 3, 'unexpected TIFF encoding'
    W, H, tw, th = tag[256][0], tag[257][0], tag[322][0], tag[323][0]
    out, across = np.zeros((H, W), 'f4'), -(-W // tw)
    for k, (o, c) in enumerate(zip(tag[324], tag[325])):
        d = np.cumsum(np.frombuffer(zlib.decompress(b[o:o + c]), 'u1').reshape(th, tw * 4), axis=1, dtype='u1')
        d = np.moveaxis(d.reshape(th, 4, tw), 1, 2)[:, :, ::-1].copy().view('<f4')[:, :, 0]
        y, x = k // across * th, k % across * tw
        q = out[y:y + th, x:x + tw]
        q[:] = d[:q.shape[0], :q.shape[1]]
    return out


DEM = np.hstack([geotiff(SRC / f'dem/N35E{t}.tif') for t in ('075', '076')])  # top left is 36 N, 75 E


def height(la, lo):
    return map_coordinates(DEM, [(36 - la) * 3600, (lo - 75) * 3600], order=3, mode='nearest')


def grid(b, W, H):
    return height(*np.meshgrid(np.linspace(b[3], b[1], H), np.linspace(b[0], b[2], W), indexing='ij'))


def lift(h, b, la, lo, top):
    """Raise a summit, which a 30 m grid always clips, to its published height."""
    H, W = h.shape
    cell = (b[3] - b[1]) * 111200 / (H - 1)
    i, j = round((b[3] - la) / (b[3] - b[1]) * (H - 1)), round((lo - b[0]) / (b[2] - b[0]) * (W - 1))
    r = int(500 / cell) + 1
    w = h[i - r:i + r + 1, j - r:j + r + 1]
    di, dj = np.unravel_index(w.argmax(), w.shape)
    i, j = int(i - r + di), int(j - r + dj)
    raw = float(h[i, j])
    yy, xx = np.mgrid[:H, :W]
    return h + (top - raw) * np.exp(-np.hypot(yy - i, xx - j) * cell / 260), [i, j], round(raw)


def save(path, h):
    v = np.clip(np.round(h) * 4, 0, 65535).astype(np.uint16)
    Image.fromarray(np.dstack([v >> 8, v & 255, 0 * v]).astype(np.uint8)).save(path, 'WEBP', lossless=True, quality=80, method=5, exact=True)
    print(path.name, h.shape, path.stat().st_size // 1024, 'KB')


meta = json.loads(INDEX.read_text(encoding='utf-8'))
K2, BROAD = (35.8811, 76.5133, 8611), (35.8106, 76.5681, 8051)

# K2's own model
m = meta['k2']
h, m['summit'], m['raw'] = lift(grid(m['b'], m['n'], m['n']), m['b'], *K2)
save(OUT / 'k2.webp', h)
q = np.linspace(0, m['n'] - 1, 320)
save(OUT / 'card/k2.webp', map_coordinates(gaussian_filter(h, m['n'] / 320 * .3), np.meshgrid(q, q, indexing='ij'), order=1))

# The whole trek, Askole to K2
b, W, H = [75.775, 35.605, 76.615, 35.935], 1536, 743
h = grid(b, W, H)
for s in (K2, BROAD):
    h = lift(h, b, *s)[0]
save(OUT / 'k2-trek.webp', h)
meta['k2-trek'] = {'b': b, 'km': 76}
INDEX.write_text(json.dumps(meta, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')

# The trail, one point about every 150 m: [row, column, height m, km from Askole]
p = np.array(json.loads((SRC / 'route-all.json').read_text()))
km = np.r_[0, np.cumsum(np.hypot(np.diff(p[:, 0]) * 111.2, np.diff(p[:, 1]) * 111.32 * np.cos(np.radians(35.74))))]
k = np.linspace(0, km[-1], round(km[-1] / .15))
la, lo = np.interp(k, km, p[:, 0]), np.interp(k, km, p[:, 1])
e = gaussian_filter1d(height(la, lo), 2)
route = [[round((b[3] - a) / (b[3] - b[1]) * (H - 1), 1), round((o - b[0]) / (b[2] - b[0]) * (W - 1), 1), round(float(z)), round(float(d), 2)] for a, o, z, d in zip(la, lo, e, k)]
(ROOT / 'src/data/k2-route.json').write_text(json.dumps(route, separators=(',', ':')))
print('trail', len(route), 'points', round(km[-1], 1), 'km', route[0], route[-1])
j = np.hypot((la - 35.704) * 111.2, (lo - 75.973) * 90.3).argmin()
print('Jhola at km', round(k[j], 1), round(float(e[j])), 'm')
