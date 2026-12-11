# 同一份 SVG 用于预览、内联复制和文件交付时，安全边界有什么差别？

2026-12-11 · [调研工单](https://github.com/xialichen/IconKiln/issues/5) · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1)

**图片预览成功，只说明浏览器能在图片模式下绘制这份内容。** 本地文件和模型生成的候选遵循同一套浏览器规则。复制源码、解压交付文件后，接收方如何使用 SVG，决定了脚本、请求和样式能影响哪里。[SVG 2 §2.2–2.3][modes]

## 同一份源码的四种用法

| 用法 | 脚本、请求与页面影响 |
| --- | --- |
| `<img>`、CSS 背景或 SVG `<image>` 预览 | 浏览器仍要取得 SVG 本身。图片内部的脚本和事件属性不运行，链接不可交互，外部文件引用受阻。文档内引用和 `data:` 不属于这里的外部文件，声明式动画仍可能播放。限制也覆盖 `foreignObject` 的子内容。[SVG 2][modes]、[MDN 图片模式][image] |
| 在页面内联 `<svg>` | 使用宿主文档的处理模式。在普通 HTML 页面中，脚本和事件属性可能执行，资源可能加载，`<style>` 可匹配图标外的元素。页面的内容安全策略（CSP）可进一步限制执行。默认 `innerHTML` 即使没有执行插入的 `<script>`，也可能触发事件属性。[SVG 2 样式 §6.4][style]、[innerHTML][inner]、[CSP][csp] |
| 显示或复制源码 | 普通 `<pre>` 的 `textContent` 和剪贴板 `writeText` 只处理文本。粘贴到编辑器后，风险取决于接收方最终按文本、HTML 还是独立 SVG 解析。复制没有清理源码。[MDN 文本插入][inner]、[剪贴板][clip] |
| ZIP 解压后用浏览器打开 SVG，或通过 `<object>`、`<embed>`、未沙箱化的 `<iframe>` 加载文档 | 脚本、事件、导航和外部资源都可能生效。独立文档的样式作用于自身，脚本访问其他窗口还受同源策略等约束。下载响应的 `attachment` 只影响当次交付，本地 `file:` 的同源处理因浏览器而异。[MDN 图片与文档][image]、[同源策略][origin]、[下载响应头][attachment] |

## 内容检查要区分什么

- **执行与导航**　除了 `<script>`，还要区分 `onload`、`onclick` 等事件属性和 `<a href>`。普通链接在激活时导航，某些导航目标如 `javascript:` 可执行代码。`<foreignObject>` 可引入 XHTML，仅检查 SVG 元素名会漏掉另一套标记及事件。[SVG 2 处理模式][modes]、[链接 §16.2][link]、[导航协议][jsurl]、[foreignObject][foreign]
- **直接与间接请求**　`<image>`、`<feImage>` 可取图，`<use href="icons.svg#mark">` 可取外部图形，跨源 `<use>` 可能被拒绝。新旧 `href` 和 `xlink:href` 同时存在时前者优先，删掉前者可能让后者生效。相对路径受基准 URL 影响。检查还要覆盖样式表、`style` 属性以及 `fill`、`stroke`、`filter` 等属性里的 `url(...)`。[SVG 2 URL 处理 §16.1.7][link]、[feImage][feimage]、[use][use]、[CSS URL][cssurl]、[表现属性 §6.6][style]
- **图形与引用**　路径、基本形状、纯色和描边可以独立绘制，`currentColor` 取决于所在上下文。渐变、裁剪、蒙版和复用图形常依赖 `url(#id)` 或 `href="#id"`。内联后，ID 在同一文档树中须唯一。即使只看到片段引用，也要核对目标是否在本图标内、类型是否正确、目标本身是否再引用外部资源。删光引用会丢掉这些效果。[绘制][paint]、[currentColor][color]、[渐变与引用链][gradient]、[裁剪][cut]、[蒙版][mask]、[ID 唯一性][ids]、[目标类型][link]

## 解析和清理各能保证什么

| 方法 | 能做到的事 | 代价和边界 |
| --- | --- | --- |
| 按 XML 解析，检查结构 | `DOMParser.parseFromString(s, "image/svg+xml")` 可发现 XML 格式错误。另查 `parsererror`、根节点名称和 SVG 命名空间。 | XML 格式正确不保证内容可内联。若改用通用 XML 解析器，可分别禁止 DTD、限制外部资源解析和文档大小，相关设置可见 [.NET DTD][dtd]、[解析器][resolver]和[字符上限][limit]。[DOMParser][parser]、[命名空间][ns] |
| 从允许的元素、属性和值重建图形 | 若只保留限定命名空间内的几何、数值和纯色，可排除这部分输出中的脚本、任意 CSS 和 URL。若保留局部引用，要同步检查定义与引用链。 | 只保留几何会损失依赖 CSS、渐变、裁剪、复用、动画或 HTML 的外观。只按标签筛选仍会留下事件和带 URL 的属性。[SVG 2 处理模式][modes]、[样式][style]、[链接][link] |
| 使用 DOMPurify | 以防跨站脚本（XSS）为目标，支持 SVG 和可选的 SVG 滤镜配置。所查版本默认禁用 `script`、`foreignObject`、`use`、`animate` 等元素。 | 复用图形或嵌入文字可能消失。默认允许 CSS，工具不保证阻止外部请求。清理后再次改写或换解析环境，仍需检查最终产物。[配置与注意事项][puri]、[元素清单][tags]、[威胁模型][threat] |
| 使用 SVGO 的特定插件 | `removeScripts` 删除脚本和 SVG 事件属性，解开链接并保留子元素。`prefixIds` 可降低多个图标内联时的 ID 冲突。 | 交互和链接会消失，样式及外部图片仍须单独处理。单独压缩 ID 反而可能让不同文件重名。[removeScripts][remove]、[prefixIds][prefix]、[cleanupIds][cleanup] |

## 无害样本与复核结果

### 同一份源码的五次加载

将下面两段分别保存为 `sample.svg` 和 `marker.svg`，通过同一台本机 HTTP 静态服务器提供，SVG 响应类型为 `image/svg+xml`。样本只改颜色并引用同目录小图。

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"
     onload="this.querySelector('#boxB').setAttribute('fill','lime')">
  <style>#outside { color: purple }</style>
  <rect id="boxA" width="30" height="30" fill="gray"/>
  <rect id="boxB" x="30" width="30" height="30" fill="gray"/>
  <rect x="60" width="30" height="30" fill="gray"/>
  <image x="60" width="30" height="30" href="marker.svg"/>
  <script>document.getElementById('boxA').setAttribute('fill','gold')</script>
</svg>
```

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="blue"/></svg>
```

每种方式单独加载。HTML 测试页先放 `<p id="outside">Outside</p><div id="slot"></div>`。复制整段样本到 HTML 源文件、直接打开 SVG，或按下表分别设置图片和容器。动态插入时 `s` 是完整样本文本，可用 `await (await fetch("sample.svg")).text()` 读取。关闭缓存，观察前两个方块的颜色、图标外文字及网络面板中的 `marker.svg`。

| 加载方式 | 第一个方块（脚本） | 第二个方块（事件） | 图标外文字 | 请求小图 |
| --- | --- | --- | --- | --- |
| `<img src="sample.svg">` | 灰 | 灰 | 黑 | 无 |
| HTML 源文件直接内联 | 金 | 亮绿 | 紫 | 有 |
| `document.getElementById("slot").innerHTML = s` | 灰 | 亮绿 | 紫 | 有 |
| `document.getElementById("slot").textContent = s` | 仅显示源码 | 仅显示源码 | 黑 | 无 |
| 浏览器直接打开 `sample.svg` | 金 | 亮绿 | 无宿主页 | 有 |

以上为 Windows 下无头 Chrome 158.0.8127.108 的实测，使用独立临时配置、本机同源 HTTP、无额外 CSP。图片模式取各色块的中心像素，其他方式读 DOM 属性、计算样式和本机请求日志。单次实测不覆盖其他引擎、桌面编辑器、`file:` 打开方式或接收方框架。

### 不联网也可能丢图

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
  <defs>
    <linearGradient id="ink"><stop stop-color="teal"/><stop offset="1" stop-color="gold"/></linearGradient>
    <circle id="dot" cx="16" cy="16" r="14" fill="url(#ink)"/>
  </defs>
  <use href="#dot"/>
</svg>
```

按[复用规则][use]和[渐变规则][gradient]，原图应为渐变圆。单独删去 `<use>` 后只剩定义，画面应为空。把两份不同配色的样本内联到同页，会产生重复 ID，可再给第二份的定义和引用同步改名后对照。此例是按规范推导的复核步骤，未对具体清理工具做版本测试。[ID 冲突说明][cleanup]

哪些内容可以入库、是否允许清理后改变外观、预览与交付是否使用同一份源码，留给[哪些 SVG 可以入库，遇到不兼容内容怎样处理？](https://github.com/xialichen/IconKiln/issues/9)讨论。

[modes]: https://www.w3.org/TR/SVG2/conform.html
[image]: https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image
[style]: https://www.w3.org/TR/SVG2/styling.html
[inner]: https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML
[csp]: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
[clip]: https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText
[origin]: https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy
[attachment]: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Disposition
[link]: https://www.w3.org/TR/SVG2/linking.html
[jsurl]: https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/javascript
[foreign]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/foreignObject
[feimage]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feImage
[use]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/use
[cssurl]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/url_function
[paint]: https://www.w3.org/TR/SVG2/painting.html
[color]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/color
[gradient]: https://www.w3.org/TR/SVG2/pservers.html
[cut]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/clipPath
[mask]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/mask
[ids]: https://www.w3.org/TR/SVG2/struct.html
[dtd]: https://learn.microsoft.com/en-us/dotnet/api/system.xml.xmlreadersettings.dtdprocessing
[resolver]: https://learn.microsoft.com/en-us/dotnet/api/system.xml.xmlreadersettings.xmlresolver
[limit]: https://learn.microsoft.com/en-us/dotnet/api/system.xml.xmlreadersettings.maxcharactersindocument
[parser]: https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString
[ns]: https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/Namespaces_crash_course
[puri]: https://github.com/cure53/DOMPurify/blob/67741b74c1b07debaf18673153cf76f4177ef239/README.md
[tags]: https://github.com/cure53/DOMPurify/blob/67741b74c1b07debaf18673153cf76f4177ef239/src/tags.ts#L194-L221
[threat]: https://github.com/cure53/DOMPurify/wiki/Security-Goals-%26-Threat-Model
[remove]: https://svgo.dev/docs/plugins/removeScripts/
[prefix]: https://svgo.dev/docs/plugins/prefixIds/
[cleanup]: https://svgo.dev/docs/plugins/cleanupIds/
