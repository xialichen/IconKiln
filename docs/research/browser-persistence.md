# 浏览器本地写入与单标签页编辑能提供哪些保证？

2026-12-11 · [调研工单](https://github.com/xialichen/IconKiln/issues/15) · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1) · [项目要怎样保存，才能在下周继续维护？](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779)

**「已保存到此浏览器」只覆盖已成功提交的那一版。** 未写入的第 30 枚图标能否备份，取决于页面是否还保有完整项目。旧页恢复时，能否继续编辑取决于它现在是否有编辑权、手上的内容是否仍然最新。[项目保存决议](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779) · [事务生命周期](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle) · [Web Locks](https://www.w3.org/TR/web-locks/#api-lock-manager-request) · [页面缓存](https://web.dev/articles/bfcache)

以下以 IndexedDB 和 Web Locks 的 W3C 工作草案为例，核对规范和浏览器文档。复验场景尚未在产品中运行，存储选型、支持范围和降级策略留待后续决定。

## 四种保证要分开看

| 问题 | 能确认什么 | 仍可能发生什么 |
| --- | --- | --- |
| 最新改动提交了吗？ | 单个请求的 `success` 只表明该请求成功。事务 `complete` 才表明已提交。还须核对本次所需写入都成功，并对应页面最新改动。[事务生命周期](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle) | 请求出错后，脚本若取消默认中止行为，事务仍可能提交其他写入。提交阶段也可能因配额或磁盘错误而中止，未必另有请求报错。`abort` 回滚该事务内的变化，已单独提交的部分不随之回滚。[请求错误](https://www.w3.org/TR/IndexedDB-3/#fire-error-event) · [提交](https://www.w3.org/TR/IndexedDB-3/#commit-transaction) · [中止](https://www.w3.org/TR/IndexedDB-3/#abort-transaction) |
| 突然断电还能读回吗？ | `relaxed` 允许交给操作系统后即报告提交。`strict` 提示浏览器先核实写入持久介质，降低断电风险。`default` 取决于浏览器与存储桶。[耐久性提示](https://www.w3.org/TR/IndexedDB-3/#transaction-durability-hint) | Chrome 从 121 起默认采用 `relaxed`。即便请求 `strict`，也无法承诺任意断电时点都能找回最后一次修改。正常刷新和重启只检验重新读取。[Chrome 对耐久性的说明](https://developer.chrome.com/blog/indexeddb-durability-mode-now-defaults-to-relaxed/) |
| 下周还在吗？ | 同设备、同浏览器配置、同源普通窗口且数据仍在，才符合[保存决议](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779)的复开条件。`persist()` 申请持久存储，可能返回 `false`。`persisted()` 查询当前状态。获准后可防止浏览器因空间压力自行清除此存储桶。[WHATWG 存储权限](https://storage.spec.whatwg.org/#persistence) · [存储 API](https://storage.spec.whatwg.org/#api) | 默认尽力保留。WebKit 还列出总体空间上限、长期无交互等清理条件，同源多个项目可能一起消失。用户仍可清除站点数据，隐私会话结束通常也会清空数据。[WebKit 存储策略](https://webkit.org/blog/14403/updates-to-storage-policy/) · [MDN 隐私窗口](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria#private_browsing) |
| 另有可恢复的备份吗？ | 活着的页面若保有完整的已确认内容，可以直接用这些数据构造文件，包含写入失败的改动。须取到文件并恢复为独立项目才能验证内容。[MDN Blob](https://developer.mozilla.org/en-US/docs/Web/API/Blob/Blob) · [项目备份要求](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779) | 用户或浏览器可以取消下载。发起下载无法证明文件已写好，也不能改变本机的保存结果。页面遭丢弃后，仅在内存里的改动可能丢失。[HTML 下载流程](https://html.spec.whatwg.org/multipage/links.html#downloading-resources) · [Chrome 页面生命周期](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) |

**配额不能预订。** `estimate()` 返回估值，配额减用量也不代表本次可写的字节数。持久存储仍受配额限制。超限可能出现 `QuotaExceededError`，提交时也可能出现 `UnknownError`。项目图标数量不能预测哪次写入会失败。[WHATWG 用量与配额](https://storage.spec.whatwg.org/#usage-and-quota) · [MDN 配额](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [IndexedDB 提交算法](https://www.w3.org/TR/IndexedDB-3/#commit-transaction)

## 谁能编辑，谁能接手？

- **同一项目只容一个编辑页。** 安全上下文中，共享同一存储桶的同源页面和工作线程可按稳定的项目身份请求同名独占锁。不同项目用不同锁名，项目改名不应改变锁名。普通窗口与隐私窗口、不同存储分区不能依赖同一把锁。[MDN Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) · [锁管理器与调度](https://www.w3.org/TR/web-locks/#lock-managers) · [作用范围与隐私会话](https://www.w3.org/TR/web-locks/#security-scope)
- **只读由应用落实。** 默认请求会等待。用 `ifAvailable` 时，不能立即授予就异步传入 `null`，这次请求不会排队接手。两页同时打开时以实际获锁者为准。锁通常随回调返回的 Promise 结束而释放。只锁单次保存无法排除两页同时编辑，锁本身也不会阻止绕过它的数据库写入。[请求行为](https://www.w3.org/TR/web-locks/#api-lock-manager-request) · [持锁期](https://www.w3.org/TR/web-locks/#concept-lock) · [事务调度](https://www.w3.org/TR/IndexedDB-3/#transaction-scheduling)
- **关闭、崩溃和隐藏的结果不同。** 文档卸载清理或执行环境终止时，规范安排取消剩余请求、释放锁。崩溃后可在浏览器回收锁后接手，规范未给出固定时限。隐藏或冻结的页面仍可能持锁。离开事件可能完全不触发，无法保证最后一次写入完成。[锁终止](https://www.w3.org/TR/web-locks/#termination-of-locks) · [Chrome 冻结与丢弃](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) · [MDN 关闭时的事务](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB#warning_about_browser_shutdown)
- **获锁不说明内容最新。** 前进后退缓存（bfcache）可恢复旧的 JavaScript 内存。`query()` 看到的锁状态随时会变，`steal` 也不会停止原持有者的代码。接手时须在获锁后重读最新项目，再允许写入。旧回调、延迟保存和重试同样要受约束。旧页若有未写入的改动，还须保住可单独备份的内容。只用 `localStorage` 先读后写标记也缺少跨进程互斥保证。[缓存恢复](https://web.dev/articles/bfcache) · [锁快照](https://www.w3.org/TR/web-locks/#api-lock-manager-query) · [抢锁限制](https://www.w3.org/TR/web-locks/#api-lock-manager-request) · [HTML Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html#webstorage)

## 两组可复验场景

### 第 30 枚写入失败，仍能从页面备份 30 枚

1. 用一次性测试项目，先通过独立读取确认已提交 29 枚。第 30 枚使用可辨认的名称和 SVG。确认入库后，分别测试请求成功后主动中止事务、限制配额令真实写入失败。记录请求和事务事件、错误名与对应改动。主动中止只能验证回滚，不能代替配额测试。[事务生命周期](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle) · [Chrome DevTools 模拟配额](https://developer.chrome.com/blog/new-in-devtools-88)
2. 保持原页打开。若整组改动在同一事务内中止且没有其他写入，独立读取仍应为 29 枚，列表计数和修改时间也应保持原值。原页应显示 30 枚和「保存失败」，较早一次成功回调不能把它改成「已保存」。[事务回滚](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle) · [验收约定](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779)
3. 在重试前下载备份，拿实际文件在有空间的另一配置中恢复为新项目，核对 30 枚、末枚源码、设置及引用信息。原页仍提示失败。解除限制、重试成功并重开原项目，再核对 30 枚。若只保留了计数、重新从本机读取 29 枚组装文件，或页面已被强制终止，均无法据此恢复第 30 枚。[备份约定](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779) · [下载可能取消](https://html.spec.whatwg.org/multipage/links.html#downloading-resources)

### 旧标签页重新可见

1. 同一普通配置中，A 编辑「官网」，B 打开「官网」，C 编辑「后台」。检查 B 只读并说明原因，C 能编辑。让 A 改一枚图标的名称并保存，分别在正常关闭 A、终止 A 的渲染进程后重试。B 须在实际获锁、重读到改名后才能编辑。若 B 也随进程退出，重开验证读取，单独记录未测到活页接手。[锁的调度](https://www.w3.org/TR/web-locks/#modes-scheduling) · [锁终止](https://www.w3.org/TR/web-locks/#termination-of-locks)
2. 另起一轮，让 A 带着旧内容切到后台、冻结，或导航离开再返回。若 A 仍持锁，B 应保持只读。若 A 已释放锁，让 B 获锁后替换一枚图标并提交。A 恢复时，B 仍持锁则 A 只能只读。B 释放后，A 重新获锁也须先读到替换后的 SVG。等旧定时器和保存回调跑完，再独立重读，确认新内容未被覆盖。[页面生命周期测试](https://developer.chrome.com/docs/web-platform/page-lifecycle-api#testing_your_app_in_the_frozen_and_discarded_states) · [缓存的旧状态](https://web.dev/articles/bfcache)
3. 分开记录普通切回、`pageshow.persisted === true` 的实际缓存恢复、丢弃后重新加载。`pagehide.persisted === true` 只说明浏览器打算缓存。若持锁阻止缓存或接手，应记录该分支未覆盖，不能用刷新代替。进程终止也无法模拟断电。[HTML 页面切换事件](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-pagetransitionevent-interface) · [Chrome 缓存诊断](https://web.dev/articles/bfcache) · [耐久性边界](https://www.w3.org/TR/IndexedDB-3/#transaction-durability-hint)
