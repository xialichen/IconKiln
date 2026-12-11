# [IcoMoon 新版怎样保存、备份和恢复本地项目，异常时有什么保障？](https://github.com/xialichen/IconKiln/issues/17)

2026-12-11 · [图铸首版产品与技术规格决策地图](https://github.com/xialichen/IconKiln/issues/1) · 对照 [IcoMoon 新版 Beta](https://icomoon.io/docs) 的本机项目。官方资料和浏览器规范先列出各自能证明的范围，文末单列界面复验与图铸的决定。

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

## 本机空白项目的界面复验

[操作记录](https://github.com/xialichen/IconKiln/issues/17#issuecomment-7622453399)使用临时几何图标留下的历史。在 Projects 页观察到默认按修改时间排序，也可以按名称、创建时间或颜色排序和反转顺序。每个项目都能单独保存，页面提醒本机数据可能丢失。

甲、乙两页打开同一项目。乙从空白重做到四枚图标，刷新后四枚仍在。甲仍显示初始版本。甲切到把 `home` 改为 `house` 的历史位置，乙刷新后看到了这个位置。最后两页都回到了空白版本。这个路径中两页都能操作历史，未观察到第二页强制只读或即时同步。

这次没有同时提交两次写入、清空站点数据、删除整个项目或制造配额不足。下载期间浏览器连接中断，未完成项目文件回导。不能据此推断 IcoMoon 如何处理冲突、同名恢复或保存失败。

## 对图铸已有约定的影响

- **核对前端引用。** 新版默认从 Unicode 私用区分配码位，也允许手动调整。字体回导可取回码位、连字及文件中已有的名称，但轮廓可能经过近似处理。恢复后可对照原图标名称、SVG 文件名、CSS 类名与字体码位，再比较替换前后的图形。按名称替换的行为无法证明删除后码位永不复用。[新版文档 · Fonts、Importing Fonts、Replacing Glyphs](https://icomoon.io/docs)
- **名称与码位。** [重名和码位实测](https://github.com/xialichen/IconKiln/issues/3#issuecomment-7616619170)中，默认导入同名图标会追加数字，开启按名称匹配替换会保留原码位。删除后 IcoMoon 曾重新使用刚空出的码位。图铸明确禁止将其分配给其他图标，详见[改名、替换或删除图标后，前端原有引用应该怎样变化？](https://github.com/xialichen/IconKiln/issues/3#issuecomment-7617663998)。
- **保存与恢复。** [项目要怎样保存，才能在下周继续维护？](https://github.com/xialichen/IconKiln/issues/2#issuecomment-7609170779)已按本次复核调整。首次使用进入空项目，允许多页编辑，旧页不得静默覆盖新版本。单项目 JSON 恢复为独立项目，随包 JSON 只带回本次交付的图标。写入第 30 枚失败时仍要能从页面备份 30 枚。这些保护措施是图铸的验收条件。
- **浏览器限制。** [浏览器本地写入与单标签页编辑能提供哪些保证？](https://github.com/xialichen/IconKiln/issues/15#issuecomment-7622492064)说明了当前适用范围。独占锁可以协调写入，首版无需让第二页始终只读。
