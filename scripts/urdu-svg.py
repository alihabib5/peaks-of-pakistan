"""Draw the site's Urdu phrases in Jameel Noori Nastaleeq Kasheeda as SVG paths.

The font file is 13 MB, too heavy to send to phones, so each phrase is shaped with
HarfBuzz and its outlines saved to src/data/urdu-svg.json at build-preparation time.
The real text stays in the page for screen readers and search engines.

Run after changing an Urdu name or heading:
    pip install uharfbuzz fonttools
    python scripts/urdu-svg.py "C:/path/to/Jameel Noori Nastaleeq Kasheeda.ttf"
"""
import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
NAME = 'Jameel Noori Nastaleeq Kasheeda.ttf'
CANDIDATES = [Path('C:/Windows/Fonts') / NAME, Path.home() / 'AppData/Local/Microsoft/Windows/Fonts' / NAME]
font_path = sys.argv[1] if len(sys.argv) > 1 else str(next((p for p in CANDIDATES if p.exists()), CANDIDATES[0]))

texts = set(json.loads((ROOT / 'src/data/urdu-text.json').read_text(encoding='utf-8')).values())
texts |= {p['u'] for p in json.loads((ROOT / 'src/data/peaks.json').read_text(encoding='utf-8')) if p.get('u')}

blob = hb.Blob.from_file_path(font_path)
hb_font = hb.Font(hb.Face(blob))
tt = TTFont(font_path, lazy=True)
glyphs = tt.getGlyphSet()
order = tt.getGlyphOrder()
upem = tt['head'].unitsPerEm

out = {}
for text in sorted(texts):
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    buf.language = 'ur'
    hb.shape(hb_font, buf, {})
    # HarfBuzz returns right-to-left runs in visual (left-to-right) order
    placed, x = [], 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        placed.append((order[info.codepoint], x + pos.x_offset, pos.y_offset))
        x += pos.x_advance
    bounds = BoundsPen(glyphs)
    for name, gx, gy in placed:
        glyphs[name].draw(TransformPen(bounds, (1, 0, 0, 1, gx, gy)))
    x0, y0, x1, y1 = bounds.bounds
    pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
    for name, gx, gy in placed:
        # flip y (fonts are y-up, SVG is y-down) and move the top-left of the bounds to 0,0
        glyphs[name].draw(TransformPen(pen, (1, 0, 0, -1, gx - x0, y1 - gy)))
    out[text] = {'w': round(x1 - x0), 'h': round(y1 - y0), 'em': upem, 'd': pen.getCommands()}
    print(f'{text}: {len(out[text]["d"]) // 1024} KB')

dest = ROOT / 'src/data/urdu-svg.json'
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'{len(out)} phrases written to {dest.relative_to(ROOT)} ({dest.stat().st_size // 1024} KB)')
