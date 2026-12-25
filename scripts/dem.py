"""Shared helpers for the Copernicus GLO-30 terrain models (used by copernicus.py and guides.py)."""
import struct, zlib
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates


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


class Dem:
    """One row of 1 degree tiles, west to east, named like N35E075."""

    def __init__(self, folder, tiles):
        self.top, self.left = int(tiles[0][1:3]) + 1, int(tiles[0][4:])
        self.h = np.hstack([geotiff(folder / f'{t}.tif') for t in tiles])

    def height(self, la, lo):
        return map_coordinates(self.h, [(self.top - np.asarray(la)) * 3600, (np.asarray(lo) - self.left) * 3600], order=3, mode='nearest')

    def grid(self, b, W, H):
        return self.height(*np.meshgrid(np.linspace(b[3], b[1], H), np.linspace(b[0], b[2], W), indexing='ij'))


def lift(h, b, la, lo, top, within=500):
    """Raise a summit, which a 30 m grid always clips, to its published height.
    The summit is the highest point within so many metres; keep that small where a higher ridge runs on."""
    H, W = h.shape
    cell = (b[3] - b[1]) * 111200 / (H - 1)
    i, j = round((b[3] - la) / (b[3] - b[1]) * (H - 1)), round((lo - b[0]) / (b[2] - b[0]) * (W - 1))
    r = int(within / cell) + 1
    a, c = max(0, i - r), max(0, j - r)
    w = h[a:i + r + 1, c:j + r + 1]
    di, dj = np.unravel_index(w.argmax(), w.shape)
    i, j = int(a + di), int(c + dj)
    raw = float(h[i, j])
    yy, xx = np.mgrid[:H, :W]
    return h + (top - raw) * np.exp(-np.hypot(yy - i, xx - j) * cell / 260), [i, j], round(raw)


def save(path, h):
    """Write heights as a lossless image: red and green hold quarter metres."""
    v = np.clip(np.round(h) * 4, 0, 65535).astype(np.uint16)
    Image.fromarray(np.dstack([v >> 8, v & 255, 0 * v]).astype(np.uint8)).save(path, 'WEBP', lossless=True, quality=80, method=5, exact=True)
    print(path.name, h.shape, path.stat().st_size // 1024, 'KB', flush=True)
