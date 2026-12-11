# 哪些 SVG 能可靠地转换成网页图标字体？

[研究工单](https://github.com/xialichen/IconKiln/issues/6) · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1) · 2026-12-11

**最稳妥的输入是已确定可见区域的单色、不透明填充轮廓。** 判断依据是最终画出来的形状，单看有没有 `<path>` 不够。以下以一枚图标对应一个普通 TrueType 轮廓字形、网页用 CSS `color` 着色为前提。结论来自规范和源码，样本尚未实际转换。哪些输入可入库、遇到损失时如何导出，仍待产品决策。[TrueType 轮廓][tt] · [CSS 文字颜色][color]

## 哪些信息能保留

| SVG 特征 | 单色字形的结果与条件 | 依据 |
| --- | --- | --- |
| 单色填充路径 | 能保存实心区域。直线和二次曲线可直接表示，三次曲线通常需近似为二次曲线，细节误差须量测。源填充色由网页前景色取代。 | [TrueType][tt]、[曲线近似][cu]、[CSS][color] |
| 带孔、交叠 | TrueType 用非零环绕规则。简单环孔让内外轮廓方向相反即可。对 `evenodd`、自交或多个独立填充，先按各自填充规则求出可见区域，再合并同色区域并整理方向。直接拼接路径可能填死孔或让重叠处变空。 | [SVG 填充][paint]、[绘制顺序][render]、[TrueType][tt] |
| 描边 | 可保留描边占据的面积。按线宽、端帽、连接和虚线等先扩成闭合轮廓，保留变换对线宽的影响。单独提取中心线会丢失线宽，开放线段可能完全消失。 | [SVG 描边形状][paint]、[路径运算][pathkit] |
| 变换、不同 `viewBox` | 可保留位置、比例和留白。合成父子变换，按视口、原点及 `preserveAspectRatio` 映射到统一坐标，再检查 Y 轴方向、基线和前进宽度。按内容外框缩放可能抹掉设计留白。 | [SVG 坐标][coords]、[字体坐标][otsvg]、[水平度量][hmtx] |
| 硬边裁剪 | 可将可见图形与有效裁剪区求交，写入结果轮廓。忽略 `clipPath` 会露出被裁掉的部分。带连续透明度的遮罩无法这样无损处理。 | [裁剪与遮罩][mask]、[求交][pathkit] |
| 多色、渐变 | 只能取单色轮廓，相邻色块可能连成一片，颜色分界和渐变会消失。若颜色承担辨识功能，即使外框相同也有信息损失。 | [SVG 渐变][gradient]、[CSS][color]、[彩色字形][colr] |

**封装与绘制能力要分开看。** [WOFF][woff] 和 [WOFF2][woff2] 封装字体数据，把同一份单色 TTF 改封装不会恢复丢失的绘制信息。OpenType 另有 [COLR][colr] 彩色图层，版本 1 还支持渐变，也可用 [SVG 表][otsvg] 表达彩色字形。下列普通轮廓流程没有验证这些彩色方案。

## 两条可查证的生成路径

- **浏览器内**　[fonteditor-core][fread] 能读取 SVG、写出 TTF、WOFF 和 WOFF2。WOFF2 需先加载并初始化 WebAssembly。可从每枚图标取得轮廓，组装到同一字体，保留字形 0 给缺字符号，在目标字形写入 `unicode: [0xE001]`。[码位表生成][fcmap] 读取这一数组，[写入器][fwrite] 检查重复码位。[SVG 导入器][fin] 会分开处理多个路径，`combinePath` 只拼接轮廓，不能代替布尔运算。它还会[按轮廓范围计算缩放][fscale]并翻转 Y 轴，须防止留白丢失或重复翻转。
- **Node 服务端**　[Fantasticon][nread] 可按图标 ID 指定 `codepoints`，如 `{ corner: 57345 }`，也能输出 CSS 和 JSON。[未指定的码位][ncp] 则按遍历顺序补分。它先写[中间 SVG 字体][nsvg]，再转 [TTF][nttf]，可继续生成 WOFF 或 [WOFF2][nw2]。本次核对的[依赖锁文件][lock]使用 svgicons2svgfont 15.0.1。该版[解析器][vsrc]跳过显式写了 `fill="none"` 的路径，对 `clipPath` 发出警告，[文档][vread]将变换支持标为实验性。
- **预处理可行性**　[Skia PathKit][pathkit] 提供描边扩展、矩阵变换、路径求交及合并。调用方还要从原 SVG 解析出正确的样式和坐标，并核对运算后的填充规则。能执行这些几何操作，并不能证明任意 SVG 可自动还原。

**码位边界。** [Unicode 私用区][pua] 的基本多文种平面范围是 U+E000–U+F8FF，共 6,400 个。OpenType 的 [`cmap` 格式 12][cmap] 也能表示补充平面。上面这版 [Fantasticon][nsvg] 用 [`String.fromCharCode`][charcode] 将输入转为单个 16 位码元，因此 U+F0001 在这一步会变成 U+0001。此限制来自工具。跨次交付要分别核对码位对应的字形和 CSS 类名，`cmap` 本身只负责字符到字形的映射。[码位表][cmap] · [输出配置][nread]

## 可复验样本与判据

下表为研究用例和预期，尚无实测通过记录。每行独立放入 `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">…</svg>`，如指定其他 `viewBox` 就替换根属性。所有位置均为 24 × 24 视口坐标，先以浏览器渲染的原 SVG 为参照。

| 用例 | SVG 内容或变体 | 应检查的结果 |
| --- | --- | --- |
| 单色基准 | `<path d="M4 4H20V8H8V16H4Z"/>` | 左上角折形，顶边长、左边短，不能上下倒置或贴边。 |
| 同向双环 | `<path fill-rule="evenodd" d="M2 2H22V22H2Z M8 8H16V16H8Z"/>` | 中心透明。只改成 `nonzero` 则中心实心，再把内环换成 `M8 8V16H16V8Z` 则重新镂空。 |
| 仅描边 | `<path d="M6 12H18" fill="none" stroke="black" stroke-width="4" stroke-linecap="round"/>` | 圆端横条，外框 x 为 4–20，y 为 10–14。对照直接转换与扩边后的结果。 |
| 偏移和变换 | `viewBox="10 20 48 48"`，内容为 `<g transform="translate(18 28)"><path d="M0 0H32V8H8V24H0Z"/></g>` | 应与单色基准重合，含留白。 |
| 长方形画布 | `viewBox="0 0 48 24"`，内容为 `<path d="M8 0H40V24H8Z"/>` | 默认等比居中，x 为 4–20，y 为 6–18。 |
| 两色 | `<path fill="red" d="M4 4H12V20H4Z"/><path fill="blue" d="M12 4H20V20H12Z"/>` | 原图左右分色。单色合并后仅剩方形，须记为颜色丢失。 |
| 渐变 | `<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><path fill="url(#g)" d="M4 4H20V20H4Z"/>` | 原图从红渐变到蓝。单色方形即使轮廓正确，仍损失渐变。 |
| 硬边裁剪 | `<defs><clipPath id="c"><rect width="12" height="24"/></clipPath></defs><path clip-path="url(#c)" d="M4 4H20V20H4Z"/>` | 只能看到 x 为 4–12、y 为 4–20 的矩形，裁剪定义本身不能成为图标。 |

### 实测时如何判定

1. **看实际字形。** 分别通过 [`@font-face`][cssfonts] 加载各格式并[等待字体加载][load]。在相同基线和字框下对比 16、24、64 px，记录空白、缺口、孔洞、边界、线宽和相邻文字位置。颜色另列损失，保留原图、字形截图和工具版本。上述尺寸为试验建议，误差阈值待实测。
2. **重做第二次交付。** 初次给折形和双环分别指定 U+E001、U+E002，重新打开项目后颠倒顺序、替换折形并新增图标，再提供原映射。用 [fontTools 的 `getBestCmap()`][ft] 核对每个码位并渲染旧 CSS。若要保持引用，原折形位置应显示新图，双环和原类名仍可用。另测改名、重复码位及 U+F0001，记录拒绝、错配或回退，避免只比字形索引或文件哈希。
3. **核对运行环境。** 在目标浏览器验证 WASM 加载、批量转换时的内存和耗时，在目标 Node 环境验证依赖安装及 WOFF2 写出。两条路径都要回读最终文件并检查网页渲染，生成文件成功只说明写出步骤完成。

[tt]: https://learn.microsoft.com/en-us/typography/opentype/spec/ttch01
[color]: https://www.w3.org/TR/css-color-4/#the-color-property
[cu]: https://fonttools.readthedocs.io/en/latest/cu2qu/index.html
[paint]: https://www.w3.org/TR/SVG2/painting.html
[render]: https://www.w3.org/TR/SVG2/render.html
[coords]: https://www.w3.org/TR/SVG2/coords.html
[otsvg]: https://learn.microsoft.com/en-us/typography/opentype/spec/svg
[hmtx]: https://learn.microsoft.com/en-us/typography/opentype/spec/hmtx
[mask]: https://www.w3.org/TR/css-masking-1/
[gradient]: https://www.w3.org/TR/SVG2/pservers.html
[colr]: https://learn.microsoft.com/en-us/typography/opentype/spec/colr
[woff]: https://www.w3.org/TR/WOFF/
[woff2]: https://www.w3.org/TR/WOFF2/
[fread]: https://github.com/kekee000/fonteditor-core/blob/04c47400895f11d857ca83f5725c0c3c0dd552a5/README.md#L10-L157
[fcmap]: https://github.com/kekee000/fonteditor-core/blob/04c47400895f11d857ca83f5725c0c3c0dd552a5/src/ttf/table/cmap/sizeof.js#L99-L130
[fwrite]: https://github.com/kekee000/fonteditor-core/blob/04c47400895f11d857ca83f5725c0c3c0dd552a5/src/ttf/ttfwriter.js#L70-L90
[fin]: https://github.com/kekee000/fonteditor-core/blob/04c47400895f11d857ca83f5725c0c3c0dd552a5/src/ttf/svg2ttfobject.js#L321-L411
[fscale]: https://github.com/kekee000/fonteditor-core/blob/04c47400895f11d857ca83f5725c0c3c0dd552a5/src/ttf/svg2ttfobject.js#L138-L165
[nread]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/README.md#L79-L130
[ncp]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/src/utils/codepoints.ts#L6-L32
[nsvg]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/src/generators/asset-types/svg.ts#L20-L37
[nttf]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/src/generators/asset-types/ttf.ts#L5-L11
[nw2]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/src/generators/asset-types/woff2.ts#L4-L11
[lock]: https://github.com/tancredi/fantasticon/blob/62fd2d1930d3720b80d62176a47e74854ed13559/package-lock.json#L7886-L7890
[vsrc]: https://github.com/nfroidure/svgicons2svgfont/blob/c65b16f85514974707c2eeaf6f4df71b602b075b/src/index.ts#L302-L342
[vread]: https://github.com/nfroidure/svgicons2svgfont/blob/c65b16f85514974707c2eeaf6f4df71b602b075b/README.md#L15-L23
[pathkit]: https://skia.googlesource.com/skia/%2B/8ce24b1d11f25a871fa23285cfd29373aa5d1d6a/site/docs/user/modules/pathkit.md
[pua]: https://www.unicode.org/faq/private_use.html
[cmap]: https://learn.microsoft.com/en-us/typography/opentype/spec/cmap
[charcode]: https://tc39.es/ecma262/multipage/text-processing.html#sec-string.fromcharcode
[cssfonts]: https://www.w3.org/TR/css-fonts-4/#font-face-rule
[load]: https://www.w3.org/TR/css-font-loading-3/
[ft]: https://fonttools.readthedocs.io/en/latest/ttLib/ttFont.html#fontTools.ttLib.ttFont.TTFont.getBestCmap
