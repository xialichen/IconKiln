# 用户自带模型时，浏览器直连与服务端转发各有什么限制？

2026-12-11 · [调研工单](https://github.com/xialichen/IconKiln/issues/7) · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1)

**先看谁发请求、谁能读到内容。** 直连时，浏览器要能访问接口并读取响应。转发时，转发服务要能访问接口，也会接触它代送的请求和返回的候选。远端服务访问 `127.0.0.1` 只会到达它自己。[Fetch 跨域检查](https://fetch.spec.whatwg.org/#cors-check) · [服务端客户端示例](https://github.com/nodejs/undici#cors) · [RFC 1122 §3.2.1.3](https://www.rfc-editor.org/rfc/rfc1122#section-3.2.1.3)

以下仅核对文档和源码，未使用密钥或发送推理请求。以普通网页、应用层转发、OpenAI Responses API 和 Ollama 本地 API 为例，不预设支持范围或部署方式。

## 四条路径

| 路径 | 成立条件和默认行为 | 可能在哪里失败 |
| --- | --- | --- |
| 浏览器 → OpenAI | [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create/) 用 JSON 和 Bearer 凭据。接口须接受网页来源和请求头。官方[要求密钥保密](https://developers.openai.com/api/reference/overview#authentication)，[JS SDK](https://github.com/openai/openai-node#requirements) 默认禁用浏览器环境。 | `dangerouslyAllowBrowser` 只解除 SDK 限制。即使允许跨域，页面代码仍可接触用户输入的密钥。所查文档未承诺任意来源都能直连。 |
| 浏览器 → 本机 Ollama | [本地 API](https://docs.ollama.com/api/authentication) 默认免认证，服务默认监听 `127.0.0.1:11434`。[默认来源列表](https://github.com/ollama/ollama/blob/41f5fe100f885aee7cf57b4b88292525d1e1739a/envconfig/config.go#L86-L108) 包括 `localhost` 等本机来源，普通公网网页需用 [`OLLAMA_ORIGINS`](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama) 增加实际网页来源。 | 服务未启动、来源未放行，或用户拒绝浏览器的本机访问许可，均可导致失败。放行来源不会改变监听地址，也不能代替认证。[Chrome 权限](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) · [Ollama 网络配置](https://docs.ollama.com/faq) |
| 浏览器 → 转发服务 → OpenAI | 同源转发可免去网页到上游的跨域检查。转发服务若与网页跨源，第一段仍受 CORS 限制。第二段如 [Undici](https://github.com/nodejs/undici#cors) 默认不执行浏览器 CORS 检查，仍须满足[上游鉴权](https://developers.openai.com/api/reference/overview#authentication)。 | 转发端出口 IP 可能不在授权范围，密钥无效可能返回 401，额度耗尽或限速可能返回 429。[错误码](https://developers.openai.com/api/docs/guides/error-codes/) |
| 浏览器 → 转发服务 → Ollama | 转发进程与 Ollama 共享回环网络时可用默认地址。运行在远端或隔离网络中时，须另有可达且受保护的连接。[回环定义](https://www.rfc-editor.org/rfc/rfc1122#section-3.2.1.3) · [监听配置](https://docs.ollama.com/faq#how-do-i-expose-ollama-on-my-network) | 改 `OLLAMA_ORIGINS` 无法打通网络。改 `OLLAMA_HOST` 可扩大监听范围，同时可能把[免认证接口](https://docs.ollama.com/api/authentication)暴露给其他机器。 |

## 浏览器要过哪些检查

- **跨源请求。** 普通网页的协议、主机、端口有一项不同就跨源。跨源 POST 使用 `application/json` 或 `Authorization`，未命中预检缓存时先发 `OPTIONS`。响应须允许该来源和相关请求头，`Authorization` 必须明确列出，通配符不能代替。[HTML 同源定义](https://html.spec.whatwg.org/multipage/browsers.html#same-origin) · [Fetch 请求头](https://fetch.spec.whatwg.org/#cors-safelisted-request-header) · [预检算法](https://fetch.spec.whatwg.org/#cors-preflight-fetch)
- **发送与读取。** 预检失败会阻止这次正式请求。正式请求发出后，若响应缺少匹配的 `Access-Control-Allow-Origin`，网页也会报网络错误，此时上游可能已处理内容。`no-cors` 限制可用请求头，网页也读不到跨源响应正文。[HTTP fetch](https://fetch.spec.whatwg.org/#http-fetch) · [CORS 检查](https://fetch.spec.whatwg.org/#cors-check) · [请求模式](https://fetch.spec.whatwg.org/#concept-request-mode)
- **地址与权限。** 网页的 [CSP `connect-src`](https://www.w3.org/TR/CSP3/#directive-connect-src) 可限制目标。HTTPS 网页请求普通 HTTP 接口通常受[混合内容规则](https://www.w3.org/TR/mixed-content/#blockable-content)阻止，回环 IP 属于[潜在可信来源](https://www.w3.org/TR/secure-contexts/#is-origin-trustworthy)。[Chrome 的本地网络访问机制](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)另要求公网网页在安全上下文中取得相应许可。许可与 CORS 分别检查，其他浏览器需分版本验证。

## 密钥、项目内容与自定义地址

- **谁接触密钥。** 用户在网页粘贴密钥再交给转发端，两端都能读到。只有密钥在服务端独立配置、从未发给网页，才能把它留在服务端。保存在 `localStorage` 会增加脚本窃取风险。转发日志、错误追踪也需排查凭据和请求正文。[OpenAI 密钥建议](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety) · [OWASP 本地存储](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage) · [日志排除项](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude)
- **谁接触项目。** 生成时可只发送描述，修改时可附所选图标的 SVG。两例接口均不要求上传整个图标库，实际范围取决于写入 [`input`](https://developers.openai.com/api/reference/resources/responses/methods/create/) 或 [`messages`](https://docs.ollama.com/api/chat) 的内容。直连时，这些内容经浏览器直接送达目标接口。OpenAI 的[滥用监测日志](https://developers.openai.com/api/docs/guides/your-data/)默认可能包含输入和输出，通常最多保留 30 天，另有例外和应用状态保留规则。Ollama 本地接口也能调用[云模型](https://docs.ollama.com/cloud)，可用 [`OLLAMA_NO_CLOUD=1`](https://docs.ollama.com/faq) 禁用云功能。
- **更换地址。** 自定义目标可收到发送给它的密钥与正文。需要核对目标和凭据的对应关系，不能假定旧密钥适合新地址。两例的路径、请求字段和返回结构也不同，单改主机名不能转换协议。[Bearer 凭据风险](https://www.rfc-editor.org/rfc/rfc6750#section-5) · [OpenAI](https://developers.openai.com/api/reference/resources/responses/methods/create/) · [Ollama](https://docs.ollama.com/api/chat)
- **转发端的额外风险。** 允许任意地址可能让外部请求借服务器访问内网或云元数据服务（SSRF）。已知上游可限定协议、主机、端口和路径。若开放公网地址，需校验全部 IPv4/IPv6 解析结果并只连接校验过的地址，排除回环、私网和链路本地等目标，禁用自动重定向并限制网络出口。需访问内网模型时另列明确授权的目标。[OWASP 服务端请求伪造防护](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

## 选定环境后如何复验

以下是待测项。先用合成 SVG、假凭据标记和受控模拟接口，不向真实模型发送项目内容。

1. 分别从正式 HTTPS 来源和本机开发来源测试，记录浏览器版本、权限允许或拒绝、预检和正式请求是否到达、成功及错误响应能否读取。模拟接口通过后仍须另核对实际提供方的跨域策略。
2. 对照浏览器、同机转发和远端转发的实际收件地址。切换目标、模拟跳转或域名解析变化，确认没有把旧凭据带给新目标。核对请求正文和各端日志是否只含预期信息。
3. 模拟未配置、拒绝访问、401、429、超时及无效候选。按[首版地图](https://github.com/xialichen/IconKiln/issues/1)核验仍能导入 SVG、管理图标库、导出 SVG ZIP 和图标字体。
