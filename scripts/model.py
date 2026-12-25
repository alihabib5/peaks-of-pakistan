"""A peak's terrain model, and where to put the camera in it. Shared by approaches.py and tours.py."""
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'src/data'
CARD = 320  # points along each side of a card's terrain


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.32 * math.cos(math.radians(a[0])))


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
