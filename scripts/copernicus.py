"""Build K2's terrain model and the K2 base camp trek (terrain and trail) from Copernicus GLO-30 elevation data.

    python scripts/copernicus.py <source folder>

The source folder holds
  dem/N35E075.tif, dem/N35E076.tif   from https://copernicus-dem-30m.s3.amazonaws.com (Copernicus_DSM_COG_10_N35_00_E075_00_DEM ...)
  route-all.json                     the trail as [lat, lon] points, from OpenStreetMap relation 21993817

Writes public/terrain/k2.webp, card/k2.webp, k2-trek.webp, src/data/k2-route.json and both entries in src/data/terrain.json.
Mapzen's tiles have holes on K2's south face, which is why these models use Copernicus instead.
"""
import json, sys
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
from dem import Dem, lift, save

ROOT, SRC = Path(__file__).resolve().parent.parent, Path(sys.argv[1])
OUT, INDEX = ROOT / 'public/terrain', ROOT / 'src/data/terrain.json'


DEM = Dem(SRC / 'dem', ['N35E075', 'N35E076'])
height, grid = DEM.height, DEM.grid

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
