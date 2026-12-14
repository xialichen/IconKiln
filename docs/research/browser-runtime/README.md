# 图铸在桌面 Edge 中的能力复验

2026-12-14 · [首版各项处理在哪里运行，采用什么技术栈和部署方式？](https://github.com/xialichen/IconKiln/issues/13)

本目录只用于复验技术选型。输入是六枚固定图标和虚构连接。没有模型推理、生产账号或真实项目。浏览器执行转换、压缩和回读，本机 HTTP 服务只提供静态文件、模拟模型响应和测试计数。代码只认识这些固定图形，不要用它处理外部文件或充当 SVG 清理器。

## 复验

Windows 上本次核对的 Edge 安装版本为 159.0.4402.55，命令行使用 Node 24.18.0、Python 3.12.10。下列命令只供复验者使用。最终用户无需安装这些工具。

```powershell
Set-Location docs/research/browser-runtime
npm ci --ignore-scripts --no-audit --no-fund
python prepare.py
node make.mjs
python size.py
python server.py
```

1. 在目录中运行上述命令。准备阶段从官方 npm 仓库和 Pyodide 发布站取得依赖。[prepare.py](prepare.py) 按 npm 包内的锁文件校验两个 wheel 的 SHA-256。[make.mjs](make.mjs) 生成 Worker 所需的模块和供交叉核对的参考包，解压后只写入已知名称的字体、CSS 和示例页。
2. 用 Edge 打开[本机复验页](http://127.0.0.1:43183/)，等待末行显示「通过」。测试时一次只运行一个页面，避免多次运行的计数相互影响。另一个回环端口 43184 模拟模型，浏览器按跨源规则访问它。故意拒绝的几次请求会产生网络错误，预期状态见下表。
3. 查看页面下方解压后的示例。点「启用模拟凭据」，分别试清除、换地址、刷新、关闭重开和离开后返回。初次显示时 `hasKey` 应为 false。随后接口测试会临时填入固定占位值，再清除。用 `cached:true` 分辨是否命中前进后退缓存。
4. 用 Ctrl+C 停止服务。运行产物位于忽略的 `.generated/`，浏览器仅在该测试源下使用名为 `kiln-research-131` 的样例数据库。

## 存储与连接

| 样本 | Edge 观察 |
| --- | --- |
| 两个同源文档分别打开数据库，读同一版本后并发写入 | 主页面和同源 iframe 各用独立连接。在覆盖同一对象仓的读写事务中核对版本，只有一次提交，另一次中止。删除后旧请求不能重建项目。 |
| 单个写入请求成功后主动中止事务 | 重新读取为 29，页面的计数为 30，序列化后写到独立副本仍为 30。这里只复验回滚和页面状态，未耗尽真实磁盘，也没有生成完整项目备份。 |
| 刷新、关页重开和从缓存恢复 | 保存的示例连接仍可读，首次显示无凭据。浏览器返回时观察到 `cached:true` 和 `hasKey:false`。手动点清除或换地址也丢弃占位值。 |
| Chat Completions 四种组合 | 文本、工具、图片、图片和工具分别发出 1、2、1、2 个 POST。第二轮包含原工具调用、匹配 ID 的文本结果。需图时再附带一条用户图文消息，图片是本地生成的 PNG。 |
| 预检被拒绝、正文已到达但响应缺少允许来源 | 页内均为 TypeError，模拟服务记录的 POST 分别为 0 和 1。服务可以识别差别，正式网页不能仅凭这个异常推断是否已发送。 |
| 鉴权、重定向、中止 | 可读的 401 与网络错误不同。拒绝跳转后，原端点已收到 1 次，跳转目标收到 0 次。中止产生 AbortError，上游已收到 1 次。 |
| 查库范围变化 | 用固定对象模拟未授权标识、准备结果时撤权、重新授权后沿用旧任务和切换项目。未发出旧结果，已完成的候选保留。此项仅验证本地判断。 |
| 日志 | 模拟服务只计数。浏览器检查的 14 条日志未含占位凭据或 SVG 原文。页面代码和浏览器网络面板仍可接触请求，不能据此保证厂商或扩展的日志行为。 |

[IndexedDB 事务调度](https://www.w3.org/TR/IndexedDB-3/#transaction-scheduling) · [提交完成事件](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/complete_event) · [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) · [Chat Completions 消息](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) · [Edge 本地网络访问](https://learn.microsoft.com/en-us/deployedge/ms-edge-local-network-access)

## SVG、字体和交付物

[固定样本](fixture.mjs)使用 saxen 12.1.0 读取标签和文字，用 css-tree 3.1.0 提取样例中的渐变引用，并为两个同名渐变分配不同的内部 ID。使用 CanvasKit 0.42.0 展开描边。只转换导出副本，原 SVG 的文字和渐变仍在随包数据中。

[模块化 Worker](worker.js)使用 [Pyodide 314.0.8](https://pyodide.org/en/314.0.8/usage/packages-in-pyodide.html) 及其自带的 fontTools 4.62.1 和 Brotli 1.2.0。经典 Worker 在本次试验中报错，换为[模块化 Worker](https://pyodide.org/en/stable/usage/webworker.html)后通过。[字体样本](fonts.py)逐一回读 cmap、轮廓类型、COLR v0 层序与 CPAL 色板，再用 fflate 0.8.2 压缩并解压。浏览器生成的四种字体、CSS、示例 HTML 与独立运行解压的六份文件逐字节一致。不同依赖版本无需字节一致。

| 格式 | 轮廓 | 全部 6 枚 | 反序 2 枚 | 双色图层 |
| --- | --- | ---: | ---: | --- |
| TTF | glyf | 1240 B | 880 B | 2 |
| OTF | CFF | 1184 B | 892 B | 2 |
| WOFF | glyf | 1020 B | 800 B | 2 |
| WOFF2 | glyf | 596 B | 484 B | 2 |

- 以 100 px 采样，所有格式的描边圆和带孔方块均有轮廓且中心透明。纯文字有码位、无着墨。渐变保留黑色轮廓。双色方块各有 3200 个红像素和 3200 个蓝像素。示例页在本机静态源下加载，已目视复核。实际双击本机文件的兼容性仍需交付验收。
- 将 `Search` 和 `search` 倒序导出，码位仍为 `U+F007` 和 `U+F001`。启用码位后缀时，在忽略大小写的文件名比较下也没有冲突。核对了 ZIP 中 SVG 与随包 JSON 的一致性，并模拟缺少 OTF 时从打包清单及 CSS 移除它。未模拟工具异常退出。
- [size.py](size.py) 对本次实验资源逐文件估算，原始 22,920,020 B，gzip 约 10,828,211 B。一次本机回环实测加载约 1490 ms，首次运行整组检查约 477 ms，复跑 87 ms。包含多种格式、子集与打包验证，均为样本观察。它们不能代表公网下载量、大库性能或对用户的时延承诺。

## 尚待产品验收的边界

静态站点部署后仍须验证 HTTPS 正式源与目标服务的授权、跨域、网络权限、工具与模型实际表现。受信服务的可用凭据应符合服务商要求。[OpenAI 的密钥说明](https://developers.openai.com/api/reference/overview#authentication)明确提醒避免在网页暴露普通密钥。

正式 SVG 处理还需覆盖多 `symbol`、完整样式与引用链、文字混排、裁剪、蒙版、虚线、嵌套变换和资源上限。选型测试没有实现通用清理、完整项目迁移或真实两次交付。在 Edge 上另测双标签页、配额不足、升级受阻、大批量和低内存设备。发布时检查运行库和依赖的许可、版权声明及[对应源码获取方式](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)。
