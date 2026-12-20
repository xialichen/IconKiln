# 更新图铸工作台

正式来源固定为 [https://iconkiln.zcy946.workers.dev/](https://iconkiln.zcy946.workers.dev/)，使用 HTTPS 默认端口 443。Cloudflare Workers Static Assets 只提供文件。站点没有应用服务器、模型代理或登录要求。

项目保存在当前浏览器配置的 IndexedDB 中。新链接把项目标识放在 `#project=` 后，HTTP 请求不带片段。早期本地版本的查询参数链接仍可读，打开旧链接的首次请求可能带上旧参数。更换协议、主机或端口会隔离原项目。需要换源时先在原站保留可用的项目备份入口，在新站验证恢复后再迁移。备份入口尚未就绪时保留原站。

## 构建

使用 Node.js 24、仓库的 npm 锁文件和桌面 Edge。选定一个从未用于其他资源的构建号，例如应用提交的短哈希。以下命令以第二次发布的构建号为例。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build -- --assetsDir assets/beb4c9f
```

测试会重建 `dist/`，最后一步才生成供发布的版本目录。检查入口指向 `/assets/beb4c9f/` 下的模块和样式。只从干净工作树的构建结果发布。排除本机配置、密钥、测试数据、源码映射和符号链接。

构建时 `scripts/notices.mjs` 核对锁文件里的生产依赖版本，收集随包许可与版权，并列出相应 npm 包地址。工作台页脚可打开[第三方许可](https://iconkiln.zcy946.workers.dev/THIRD-PARTY.txt)。其中包括 Lucide 随附的 Feather 版权、CanvasKit 的 BSD 许可、Pyodide 的 MPL 2.0 许可及对应版本的源码下载地址，以及 CPython、Emscripten 和 Python 安装包的声明。

字体工具由 `scripts/font-assets.mjs` 校验。npm 锁定 CanvasKit 和 Pyodide 版本，脚本按 SHA-256 核对单独复制的模块、WASM、Python 标准库、软件包清单和许可。按 Pyodide 清单下载并校验 wheel，原样提供文件，从中提取许可。构建机首次准备时会访问 GitHub 的原始文件服务和 jsDelivr。可按[本地开发说明](../README.md#本地开发)提前缓存。更换版本时同步核对摘要、许可、上游源码链接和 wheel 依赖。

发布清单应包含 `assets/<构建号>/font-runtime/` 下的全部文件和同版本的字体 Worker。用新 Edge 配置在工作台先导出 SVG，检查此时还没有请求字体工具。再选用「图标字体」，核对模块和 WASM 的响应、缓存和同源路径，下载并解压 ZIP，在磁盘打开示例页。切换站点入口后，之前已经打开的工作台仍需能首次准备字体。

## 分两步切换入口

使用有权限的 Cloudflare 连接和 [Workers 静态资源上传接口](https://developers.cloudflare.com/workers/static-assets/direct-upload/)。目标脚本名为 `iconkiln`，账号子域为 `zcy946`。先核对当前发布版本，避免覆盖其他人的更新。保留历次正式构建归档，包含各版 `assets/`、原入口、许可和根目录图片。

1. 在另一终端运行 `node scripts/check-release.mjs`。脚本使用独立的 Edge 配置，在当前正式版导入测试图标。看到「已保存一枚图标」后，在 15 分钟内完成下面的切换。
2. 用旧版的根目录文件和历次版本资源组成暂存目录。把本次 `dist/assets/<构建号>/` 加入对应路径。已发布路径的内容不得改变。初次建站时直接使用首版入口和资源。
3. 以上传接口的三步流程发布暂存目录。对每个文件登记以 `/` 开头的路径、字节数及摘要。用原始字节的 Base64 拼接不带点的扩展名，取 SHA-256 的前 32 个十六进制字符。每次登记完整清单，按返回的分组上传缺失文件，使用完成令牌提交仅含 `assets` 元数据的版本。令牌只在发布过程中传递，不写到文件或日志。
4. 把 `dist/_headers` 内容作为 `assets.config._headers` 传入，不把它登记为可访问文件。不附加服务端脚本或绑定。路径不存在时返回 404。初次发布时启用固定的 workers.dev 地址，关闭预览地址。
5. 用 Edge 确认入口仍指向旧版，并从网络读取两版模块、样式、Worker 和其他按需资源，与本地文件逐项对照摘要。JavaScript 用 `text/javascript`，CSS 用 `text/css`，WASM 用 `application/wasm`。核对版本文件的长期缓存、压缩和同源请求。
6. 保留全部版本目录，用本次 `dist/` 的入口、许可和根目录图片替换对应文件，再按同样流程上传完整清单。保留此次构建归档。需要回退时也要保留新旧资源，先确认旧版能读取最新的本机数据。

脚本会轮询入口，发现 ETag 变化后主动重取旧脚本，并用旧页再做一次 SVG 预览。随后关闭 Edge，用原配置重开项目，检查项目地址、库内图形和字体码位，同时检查请求。脚本结束时清理专用测试配置。另用新配置逐项核对当前文件与清单，确认缺失路径返回 404。

## 2026-12-20 正式来源实测

Windows 10.0.22000 x64，桌面 Edge 159.0.4402.55，Node.js 24.18.0，npm 11.16.0。使用本机正常联网的 Edge，首访为新配置，更新后沿用原配置。资源摘要通过绕过浏览器缓存的同源 GET 核对。时间为 UTC。

| 时间 | 入口与构建 | 实际结果 |
| --- | --- | --- |
| 07:31:14 | 提交和目录 `312109b` | 首访 200，入口条件请求 304。导入单色房屋 SVG，确认已保存，码位 U+F001 |
| 07:33:14 | 旧入口，新增 `beb4c9f` 目录 | 新旧两版资源及公共文件共 10 项，均返回 200，解压后的 SHA-256 与本地一致。旧入口尚无「连接模型」按钮 |
| 07:34:30 | 提交 `6d0a0ef`，目录 `beb4c9f` | 显示「连接模型」。10 项文件再次匹配，旧页重新读取旧主模块和 Worker 后可继续预览。许可页显示 UTF-8 中文，缺失的 JS 返回 404 |
| 07:34:36 | 同一配置重启 Edge | 新入口条件请求 304。从项目列表打开同一地址，图形与 U+F001 一致。新版可继续预览 |

两版入口都返回 `Cache-Control: no-cache`。下表为解压后内容的 SHA-256。两个版本目录内的主模块和 SVG Worker 都返回 `text/javascript`，压缩编码为 `zstd`，缓存为 `public, max-age=31536000, immutable`。

| 文件 | SHA-256 |
| --- | --- |
| 旧入口 | `5a15548d1db9a26a2cdaf5062ec90b4a9b30b144b6d6f7e47162829b344a88d4` |
| 新入口 | `241bf60f02ba2dae5365ca78dffa9a81357e4a7ddf7309f1aaa8c8da99f776b6` |
| 旧版 `index-BzigA_4D.js` | `56d96c0001b2f13655556a47e0aea16ba1e973b8a929f1f6e78b73e2747de113` |
| 新版 `index-mFz-RIkC.js` | `95b37cb35251f1c11af9e9f7e42690b42f125b1574834da6d832e3acc1716c07` |
| 两版 `check.worker-kpjPSbej.js` | `073ced8a8bf351492a15bd6030f31686e4bb37fb734f9833daf851db21c75e86` |

整个建库、保存、打开与预览流程中，Edge 只发起同源静态 GET 请求，没有查询参数或请求体，没有向托管方发送项目或加载第三方脚本。测试未连接模型。两版构建都不含 WASM，待字体工具接入后再核对其实际响应、摘要、初始化和许可。
