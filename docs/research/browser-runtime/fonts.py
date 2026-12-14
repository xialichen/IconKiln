# Synthetic paths only. All geometric input is a JSON value, never Python source.
from io import BytesIO
import json, base64
import fontTools, brotli
from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

def build(rows):
    paths = {'.notdef': ''}
    cmap, layers, palette = {}, {}, []
    for row in rows:
        name, parts = row['key'], row['parts']
        cmap[row['cp']] = name
        paths[name] = ' '.join(part[0] for part in parts)
        if len(parts) > 1:
            layers[name] = []
            for i, (d, color) in enumerate(parts):
                component = name + '.layer' + str(i)
                layers[name].append((component, len(palette)))
                paths[component] = d
                palette.append(tuple(v/255 for v in color) + (1.0,))
    def outlines(tt):
        fb = FontBuilder(1000, isTTF=tt)
        fb.setupGlyphOrder(list(paths))
        fb.setupCharacterMap(cmap)
        glyphs = {}
        for name, path in paths.items():
            target = TTGlyphPen(None) if tt else T2CharStringPen(1000, None)
            writer = Cu2QuPen(target, max_err=0.5) if tt else target
            if path:
                parse_path(path, TransformPen(writer, (10,0,0,-10,0,850)))
            glyphs[name] = target.glyph() if tt else target.getCharString()
        family = 'KilnTestTT' if tt else 'KilnTestCFF'
        if tt:
            fb.setupGlyf(glyphs)
        else:
            fb.setupCFF(family, {'FullName':family, 'FamilyName':family, 'Weight':'Regular'}, glyphs, {})
        fb.setupHorizontalMetrics({g:(1000, round(max(0, getattr(outline, 'xMin', 0)))) for g,outline in glyphs.items()})
        fb.setupHorizontalHeader(ascent=850,descent=-150)
        fb.setupNameTable({'familyName':family, 'styleName':'Regular', 'psName':family, 'fullName':family})
        fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=850, usWinDescent=150)
        fb.setupPost()
        if layers:
            fb.setupCOLR(layers, version=0)
            fb.setupCPAL([palette])
        fb.font.recalcTimestamp = False
        fb.font['head'].created = fb.font['head'].modified = 3800000000
        return fb.font
    out, report = {}, {}
    for fmt in ('ttf','otf','woff','woff2'):
        try:
            font = outlines(fmt!='otf')
            if fmt.startswith('woff'):
                font.flavor = fmt
            data = BytesIO()
            font.save(data)
            blob = data.getvalue()
            reread = TTFont(BytesIO(blob))
            assert reread.getBestCmap() == cmap
            assert ('CFF ' in reread) == (fmt=='otf')
            if layers:
                assert reread['COLR'].version == 0
                actual = reread['COLR'].ColorLayers
                assert {g:[(p.name,p.colorID) for p in items] for g,items in actual.items()} == layers
                colors = [list(c) for c in reread['CPAL'].palettes[0]]
                assert colors == [[0,0,255,255],[255,0,0,255]]
            out[fmt] = base64.b64encode(blob).decode('ascii')
            report[fmt] = {'bytes':len(blob),'map':len(cmap),'layers':len(palette),'kind':'CFF' if 'CFF ' in reread else 'glyf'}
        except Exception as error:
            report[fmt] = {'error':repr(error)}
    return {'data':out, 'tables':report}
json.dumps([build(batch) for batch in json.loads(sample_rows)])
