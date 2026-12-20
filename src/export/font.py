import json
from io import BytesIO

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont


def build_font(rows, cmap, is_ttf):
    def new_pen():
        return TTGlyphPen(None) if is_ttf else T2CharStringPen(1000, None)

    def finish(pen):
        return pen.glyph() if is_ttf else pen.getCharString()

    def glyph(path, box):
        pen = new_pen()
        if path:
            # 按视口等比居中到字框，SVG 向下的 Y 轴翻转为字体中向上的 Y 轴。
            x, y, w, h = box
            scale = 1000 / max(w, h)
            dx = 500 - (x + w / 2) * scale
            dy = 350 + (y + h / 2) * scale
            writer = Cu2QuPen(pen, max_err=0.5) if is_ttf else pen
            target = TransformPen(writer, (scale, 0, 0, -scale, dx, dy))
            for reverse, contours in enumerate(path):
                if contours:
                    parse_path(contours, ReverseContourPen(target) if reverse else target)
        return finish(pen)

    glyphs = {'.notdef': finish(new_pen())}
    layers, palette = {}, {}
    for row in rows:
        name = cmap[row['codepoint']]
        glyphs[name] = glyph(row['path'], row['box'])
        # 基础字形保留单色并集，按绘制顺序附加的图层不进入 cmap。
        for i, layer in enumerate(row['layers']):
            component = f'{name}.layer{i}'
            glyphs[component] = glyph(layer['path'], row['box'])
            rgba = tuple(v / 255 for v in layer['color'])
            index = palette.setdefault(rgba, len(palette))
            layers.setdefault(name, []).append((component, index))

    fb = FontBuilder(1000, isTTF=is_ttf)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    if is_ttf:
        fb.setupGlyf(glyphs)
    else:
        fb.setupCFF('IconKiln', {'FullName': 'IconKiln', 'FamilyName': 'IconKiln',
                                 'Weight': 'Regular'}, glyphs, {})
    fb.setupHorizontalMetrics({key: (1000, getattr(glyph, 'xMin', 0)) for key, glyph in glyphs.items()})
    fb.setupHorizontalHeader(ascent=850, descent=-150)
    fb.setupNameTable({'familyName': 'IconKiln', 'styleName': 'Regular',
                       'psName': 'IconKiln', 'fullName': 'IconKiln'})
    fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=850, usWinDescent=150)
    fb.setupPost()
    if layers:
        fb.setupCOLR(layers, version=0)
        fb.setupCPAL([list(palette)])
    fb.font.recalcTimestamp = False
    fb.font['head'].created = fb.font['head'].modified = 3800000000
    return fb.font


def serialize(font, ext, cmap):
    font.flavor = ext if ext in ('woff', 'woff2') else None
    data = BytesIO()
    font.save(data)
    check = TTFont(data)
    table = 'CFF ' if ext == 'otf' else 'glyf'
    if check.getBestCmap() != cmap or table not in check or check.flavor != font.flavor:
        raise ValueError('字形映射不一致')
    return data.getvalue()


def build_fonts(rows):
    cmap = {row['codepoint']: f"i{row['codepoint']:X}" for row in rows}
    files = {}
    for is_ttf, formats in ((True, ('ttf', 'woff', 'woff2')), (False, ('otf',))):
        try:
            font = build_font(rows, cmap, is_ttf)
        except Exception:
            # 两种轮廓分别构建，某一类轮廓超出格式限制时仍可交付另一类。
            continue
        for ext in formats:
            try:
                files[ext] = serialize(font, ext, cmap)
            except Exception:
                # 只返回写出并通过回读的格式，工作台按缺少的文件提示失败项。
                continue
    return files


build_fonts(json.loads(icon_data))
