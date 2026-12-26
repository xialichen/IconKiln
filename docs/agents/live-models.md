# 使用 Windows 凭据运行真实模型测试

在 Windows 上使用 Node.js 24、桌面 Edge 和 PowerShell 7（`pwsh`）。首次准备仓库时运行 `npm ci`。日常 `npm test` 不读真实凭据，也不调用付费模型。

## 准备与检查

在「控制面板 → 凭据管理器 → Windows 凭据 → 普通凭据」添加或更新下表中的条目。密码栏填写对应的 API Key，用户名栏可以填服务名。已有条目可直接复用。

| 普通凭据名称 | 命令参数 | 模型 | 唯一接收方 |
| --- | --- | --- | --- |
| `IconKiln/Test/DeepSeek` | `deepseek` | `deepseek-flash` | `https://api.deepseek.com/v1/chat/completions` |
| `IconKiln/Test/OpenAI` | `openai` | `gpt-5.4-mini` | `https://api.openai.com/v1/chat/completions` |

在仓库根目录运行下列命令。检查只确认两项凭据能否读取、格式是否可用，不联网，也不验证余额或服务权限。

```sh
npm run test:live -- check
```

Windows 的 [CredReadW](https://learn.microsoft.com/windows/win32/api/wincred/nf-wincred-credreadw) 按当前登录会话读取凭据。遇到 `CredReadW 1168` 时先核对条目名称、类型和 Windows 用户。若 Codex 的沙箱使用独立账户，请在保存凭据的用户会话中运行上述命令。不要把密钥复制到聊天、命令行、环境变量或仓库文件里。

## 运行一次旗帜测试

每次改代码后先构建。下面两条实测命令分别使用对应服务，按需要选择执行。

```sh
npm run build
npm run test:live -- deepseek library
npm run test:live -- openai library
```

测试在独立的 Edge 上下文中打开本地 `dist/` 构建，导入五枚合成图标，使用「工具与图片」模式，只输入「给我一个旗帜图标」。无需访问正式站点或打开日常浏览器中的项目。可将命令最后一个参数替换为下表中的场景。

| 场景 | 项目 AI 指令与授权 | 复核要点 |
| --- | --- | --- |
| `default` | 默认指令，未授权查库 | 单色圆角线条、无填充，模型未取得库内图标 |
| `library`（省略时使用） | 默认指令，授权查库 | 预览列出参考图。检查是否沿用 `#25354a`、线宽 2、圆形端点和圆角连接 |
| `custom` | 自定义指令，未授权查库 | `#e54b18` 橙红色实心旗帜，无描边 |
| `all` | 依次运行以上三种场景 | 对比同一模型的三个结果，遇到错误停止 |

每个场景最多向服务发起 6 次请求。模型可能多次试画或查库。测试使用 [DeepSeek Chat Completions](https://api-docs.deepseek.com/) 的 `max_tokens=8192`，以及 [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) 的 `max_completion_tokens=2048` 和 `store=false`。失败时不自动重试，超时后也可能已计费。排查后只重跑需要的场景。

## 核对结果

控制台列出每次调用的工具、结束原因、输入输出 token，以及候选的 SVG 样式。截图保存在 `playwright-report/live/<服务名>-<场景>.png`，再次运行同一场景会更新截图。工具调用记录能区分查看参考图和试画。候选区的「参考图」只列出交付前已发给模型的图形。

脚本检查简单图元及其父节点的 SVG 属性。无候选、查库场景首枚候选未使用参考图、线条或填充不符合场景要求都会报错。查库时若使用了其他单色描边，脚本会单独提示色差。请结合截图检查颜色、造型和比例。候选数量及工具调用顺序可以变化。

[测试入口](../../scripts/test-live-models.mjs) 通过 Playwright 拦截隔离页面的请求，候选区的回环地址仅用于测试，不启动代理监听。网页使用随机占位凭据。[PowerShell 子进程](../../scripts/model-request.ps1) 只读取对应的普通凭据，在内存中给发往固定官方地址的请求添加认证头，禁止重定向。测试不把真实密钥传给网页，也不更改工作台的连接限制。

## 2026-12-26 本地实测

首次测试中，OpenAI 在未授权时画出了红色旗帜。随后把默认的单色圆角风格具体写成 SVG 属性，并明确要求同一候选只交付一次。下表记录调整后每个场景最后一次完成的结果。

| 场景 | DeepSeek Flash | GPT-5.4 mini |
| --- | --- | --- |
| 默认，未授权 | 4 枚，单色圆角线条，线宽 1.5 | 1 枚，单色圆角线条，线宽 2 |
| 默认，已授权 | 浏览后读取 2 枚参考图，交付 3 枚，沿用 `#25354a` | 浏览后读取 3 枚参考图，交付 3 枚，使用 `currentColor`，与参考色值有差异 |
| 自定义，未授权 | 4 枚，橙红色实心 | 1 枚，橙红色实心 |

授权场景中两家模型都采用线宽 2、圆形端点、圆角连接和无填充。初测时 DeepSeek 曾用完 3072 个输出 token，OpenAI 曾触及请求次数上限，另有一次连接失败。上表不含这些未完成的尝试。当前测试的 DeepSeek 输出上限已提高到 8192，单次 HTTP 等待上限为 90 秒。工作台原有的任务超时和调用限制未改动。
