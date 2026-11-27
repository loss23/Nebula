"""Build the NebulaPixel TTF from the 5x7 glyph table, so the app and website share one pixel font.

Usage: python3 build_font.py <font5x7.json> <out.ttf>
"""
import json
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

PX = 100          # font units per pixel
ADV = 6 * PX      # 5 px glyph + 1 px spacing
ASC, DESC = 8 * PX, 2 * PX

src, out = sys.argv[1], sys.argv[2]
table = json.load(open(src))

names = {" ": "space"}
glyph_order = [".notdef"]
cmap = {}
glyphs = {}


def draw(rows):
    pen = TTGlyphPen(None)
    for r, bits in enumerate(rows):
        y = (6 - r) * PX  # row 0 is the top; baseline at the bottom row
        for c in range(5):
            if bits & (1 << (4 - c)):
                x = c * PX
                # clockwise square for TrueType
                pen.moveTo((x, y))
                pen.lineTo((x, y + PX))
                pen.lineTo((x + PX, y + PX))
                pen.lineTo((x + PX, y))
                pen.closePath()
    return pen.glyph()


glyphs[".notdef"] = draw([31, 17, 17, 17, 17, 17, 31])
for ch, rows in table.items():
    name = names.get(ch, "uni%04X" % ord(ch))
    glyph_order.append(name)
    glyphs[name] = draw(rows)
    cmap[ord(ch)] = name
    if ch.isalpha():
        cmap[ord(ch.lower())] = name  # all-caps font: lowercase maps to capitals

fb = FontBuilder(unitsPerEm=1000, isTTF=True)
fb.setupGlyphOrder(glyph_order)
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({n: (ADV, 0) for n in glyph_order})
fb.setupHorizontalHeader(ascent=ASC, descent=-DESC)
fb.setupNameTable({"familyName": "NebulaPixel", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=ASC, sTypoDescender=-DESC, usWinAscent=ASC, usWinDescent=DESC)
fb.setupPost()
fb.save(out)
print("wrote", out, len(glyph_order), "glyphs")
