import json
from io import BytesIO

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont


def build_font(rows):
    cmap = {}
    glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    for row in rows:
        cp = row['codepoint']
        name = f'i{cp:X}'
        cmap[cp] = name
        pen = TTGlyphPen(None)
        if row['path']:
            # 按视口等比居中到字框，SVG 向下的 Y 轴翻转为字体中向上的 Y 轴。
            x, y, w, h = row['box']
            scale = 1000 / max(w, h)
            dx = 500 - (x + w / 2) * scale
            dy = 350 + (y + h / 2) * scale
            writer = TransformPen(Cu2QuPen(pen, max_err=0.5), (scale, 0, 0, -scale, dx, dy))
            parse_path(row['path'], writer)
        glyphs[name] = pen.glyph()

    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({key: (1000, getattr(glyph, 'xMin', 0)) for key, glyph in glyphs.items()})
    fb.setupHorizontalHeader(ascent=850, descent=-150)
    fb.setupNameTable({'familyName': 'IconKiln', 'styleName': 'Regular',
                       'psName': 'IconKiln', 'fullName': 'IconKiln'})
    fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=850, usWinDescent=150)
    fb.setupPost()
    fb.font.recalcTimestamp = False
    fb.font['head'].created = fb.font['head'].modified = 3800000000
    data = BytesIO()
    fb.font.save(data)
    check = TTFont(data)
    if check.getBestCmap() != cmap or 'glyf' not in check:
        raise ValueError('字形映射不一致')
    return data.getvalue()


build_font(json.loads(icon_data))
