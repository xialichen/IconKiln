# [IcoMoon 新版怎样保存、备份和恢复本地项目，异常时有什么保障？](https://github.com/xialichen/IconKiln/issues/17)

2026-12-11 · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1) · 范围为 [IcoMoon 新版 Beta](https://icomoon.io/docs) 的公开资料。下文区分官方说明、浏览器限制和待复验项，不含界面实测。

**要接着编辑原项目，先找当前浏览器中的记录。需要迁移时，官方提供单项目 JSON，包含近期撤销和重做历史。若只剩导出包，可尝试用随包 JSON 找回图标，完整设置和历史能否回来要另行核对。** [新版文档 · Projects、Export Panel](https://icomoon.io/docs) · [新版 FAQ · 项目丢失](https://icomoon.io/faq)

## 从哪里继续工作

- **首次进入与再次打开。** 首次直接加载空项目。左上角返回 Projects 可管理多个项目、排序和标色。项目内的历史刷新后仍在，撤销后再编辑会产生分支。文档未指明每次重进的落点、默认排序、本机每次自动写入的时点或成功提示。[新版文档 · Main Usage、Projects](https://icomoon.io/docs) · [新版发布说明](https://icomoon.io/news/new-app-beta)
- **本机与账号。** 免费使用无需注册。注册页和项目页会提示免费项目只保存在浏览器中。Basic 和 Unlimited 提供账号自动保存及发起共享的能力。更新公告已放宽访客限制，免费账号可受邀参与别人的共享项目，自己的免费本地项目仍无账号备份。[注册提示](https://icomoon.io/signup) · [新版 FAQ](https://icomoon.io/faq) · [方案对照](https://icomoon.io/pricing) · [账号自动保存](https://icomoon.io/about_plans) · [访客规则更新](https://icomoon.io/news/invite-non-paid-accounts)

## 文件和入口决定能找回什么

| 操作 | 官方明确的范围 | 仍需核对 |
| --- | --- | --- |
| 在 Projects 打开已有项目 | 继续使用浏览器中已有的项目。标记会保存，临时选区不会保存。[Projects、Imported Glyphs](https://icomoon.io/docs) | 重开后哪些视图偏好跟随项目。 |
| 在 Projects 下载单项目 JSON，再拖回项目页或点 Import | 可把项目导回，文件含近期撤销和重做历史。官方示例里有改名、移除图标、增减导出格式等历史项。[Projects、History & Branches](https://icomoon.io/docs) | 各项导出设置、分支和单枚图标历史保留多少，同名时新建、合并还是覆盖。 |
| 备份全部项目 | 官方文字说明可逐项目下载 JSON，未列出批量备份的文件结构。[Projects](https://icomoon.io/docs) · [离线存储说明](https://icomoon.io/about_plans) | 用两个不同项目实测，检查是否逐项还原图标、设置和历史，是否带入全局偏好。 |
| 从 SVG 或字体等导出包取回 `.icomoon.json` | 常规导出包附有可重新导入的 JSON。FAQ 建议项目丢失时用它找回图标。导出可以只选部分图标。[Export Panel](https://icomoon.io/docs) · [新版 FAQ](https://icomoon.io/faq) | 只导出部分图标时，随包 JSON 是否含其余图标，能否还原原项目设置与历史。 |
| 在项目内用 Import 导入图标 | 当前项目可以接收 SVG、字体、导出包 JSON 和旧版 JSON。可开启按文件名匹配现有图标名称来替换图形，保留码位等元数据。[Import Panel、Replacing Glyphs](https://icomoon.io/docs) | 仅看见图标出现，不能据此认定原项目及设置已恢复。 |

[旧版文档 · Saving & Loading](https://icomoon.io/old-docs)明确写到 IndexedDB 自动保存，以及经项目管理器导入 `selection.json` 会带回项目设置。新版文档没有给出同样的承诺。

## 异常时能确认什么

| 场景 | 证据与边界 |
| --- | --- |
| 误删或清除站点数据 | 新版历史示例可撤销项目内的图标移除，未说明整个项目删除后的确认、回收站或找回期限。隐私会话结束可能清空本地数据。若已清除存放项目的站点数据，免费账号没有云副本可取，可用此前另存的文件尝试恢复。[历史示例](https://icomoon.io/docs) · [新版 FAQ](https://icomoon.io/faq) · [浏览器存储清理](https://storage.spec.whatwg.org/#management) |
| 两个标签页打开同一项目 | 浏览器可用独占锁协调写入。IcoMoon 公开说明涉及共享项目的权限，未说明本机第二页是否只读、怎样同步或防止旧版本覆盖。[W3C Web Locks](https://www.w3.org/TR/web-locks/#api-lock-manager-request) · [新版文档 · Live Collaboration](https://icomoon.io/docs) |
| 空间不足或写入失败 | 浏览器写入可能因配额不足失败。IcoMoon 未说明失败提示、重试或备份是否含尚未写入的改动。刷新后历史仍在，只能证明正常重载的行为。[W3C IndexedDB 事务](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle) · [新版发布说明](https://icomoon.io/news/new-app-beta) |

## 对图铸已有约定的影响

- **核对前端引用。** 新版默认从 Unicode 私用区分配码位，也允许手动调整。字体回导可取回码位、连字及文件中已有的名称，但轮廓可能经过近似处理。恢复后可对照原图标名称、SVG 文件名、CSS 类名与字体码位，再比较替换前后的图形。按名称替换的行为无法证明删除后码位永不复用。[新版文档 · Fonts、Importing Fonts、Replacing Glyphs](https://icomoon.io/docs)
- **沿用已决边界。** 图铸已定先展示项目列表、按单项目备份、恢复为独立副本、确认删除后靠备份找回。还要单独验证同项目第二页只读、接手时重读最新内容，以及第 30 枚写入失败时仍能从页面备份 30 枚。上述资料不足以证明 IcoMoon 也满足这些条件。[项目要怎样保存，才能在下周继续维护？](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779) · [浏览器本地写入与单标签页编辑能提供哪些保证？](https://github.com/xialichen/IconKiln/issues/15#issuecomment-7609328844)
