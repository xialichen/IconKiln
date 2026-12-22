# 整理信息的保存与交付边界

[工单 #63](https://github.com/xialichen/IconKiln/issues/63) 的五项检查于 2026 年 12 月 23 日通过。使用本机生产预览、桌面 Edge 159.0.4402.72、Node.js 24.18.0 和合成数据。剪贴板隔离在测试页，模型服务仅监听本机回环地址，凭据为占位文本。

合成图标 `home` 和 `mail` 分别是 24 × 24 视口内半径 3、4 的圆，码位为 U+F001、U+F002。只给 `home` 添加标签「私有检索词-6941」「内部别名-4157」、备注「内部说明-9003」，并在「内部交付组-8352」中标记它。

| 检查 | 实测结果 |
| --- | --- |
| 项目和备份 | 重开和恢复后，搜索第一条标签均只找到 `home`，两条标签、备注和标记都保留。`project.json` 与 `restored.json` 除副本名称外相同，含 8 个历史节点。可撤销和重做标记。已删除的 `retired` 仍占用 U+F003，新增 `next` 得到 U+F004。 |
| 快速取用 | `clipboard.json` 记录单选及双选四种复制内容。SVG、名称、实际字符逐项相符，每行 Data URI 解码后只含对应图形。单选得到 `home.svg`，双选 ZIP 只有 `home.svg` 与 `mail.svg`。 |
| 常规交付 | 选中 `mail`，范围设为「已标记 1」。SVG、字体、组合包分别解出 2、7、8 个文件。`icons.json` 只列 `home`、61441、库内 SVG，含 SVG 文件的包另有相对路径。四种字体用 fontTools 读回均只映射 U+F001。示例页实际使用 `icon-home`。图形、TTF、OTF、WOFF、WOFF2、CSS、HTML 与整理前选中 `home` 导出的 `control.zip` 对应文件逐字节相同。 |
| 随包 JSON 回导 | 在另一项目按相反顺序导入两枚圆，再两次导入实际的 `source/icons.json`。默认新增 `home1`（U+F003），标签、备注和标记为空。按名替换把原 `home` 半径从 4 改为 3。`before.json` 和 `after.json` 中它的身份、U+F002、目标标签、目标备注及默认集标记一致。 |

## 受控服务收到的内容

授权后输入「画一个圆形」，收起候选再整理、标记和搜索。点击生成前没有预检或模型请求，生成后 `/v1/chat/completions` 收到三次请求。`requests.json` 保留路径和请求体，不记录认证头。

1. 首次请求不含四处独有文本。
2. 服务主动以第一条标签调用 `search_icons`，结果为空。按 `home` 查询和 `browse_icons` 浏览首枚都只列名称与任务标识，浏览另附缩略图。
3. 用查询所得标识调用 `get_icon`，只返回该标识、名称和库内 SVG。

第二、三次请求都包含模型自己给出的查询参数。扣除各自这一次回传，全部请求均未检出独有文本或标记关系。

## 复验

按[本地开发说明](../../README.md#本地开发)准备依赖。运行[项目与交付测试](../../tests/metadata-boundary.spec.ts)和[受控查库测试](../../tests/library-access.spec.ts)，为每轮实物指定新目录。在 `e1404ae` 上运行这两组共 15 项，全部通过。

```powershell
$env:ICONKILN_PORT = '4563'
npm test -- --workers=1 tests/metadata-boundary.spec.ts tests/library-access.spec.ts --output=../evidence-63
```
