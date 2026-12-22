# 工作台连续交付与千枚图标验收

[工单 #64](https://github.com/xialichen/IconKiln/issues/64) 于 2026 年 12 月 23 日在本机生产预览通过。构建 `0f9384a`，入口 `/assets/index-7caH6oIU.js`，Node.js 24.18.0，桌面 Edge 159.0.4402.72，视口 1440 × 980。Windows 10.0.22000 x64，i7-12700H，20 个逻辑处理器，15.71 GiB 内存。两套独立的 Edge 持久配置共启动五次，全程未配置模型。仅观察到本机同源静态 GET 请求。同机接手已验证，另一台实体电脑仍由 [#46](https://github.com/xialichen/IconKiln/issues/46) 跟踪。

## 连续三次计时

[工作台样本](../../tests/fixtures/thousand.ts) 共 1,000 份不同的 SVG，230,766 字节。保留常规样本的 home、user、star、mail，首组图表换成左、右、上、下箭头。其余为柱状图、折线图、时钟、双色电池各 248 枚。[逐项记录](workbench-0f9384a.json) 含样本摘要和 39 次计时，单位为毫秒。样本按输入顺序取名称、源码和预期码位，摘要算法见[交付测试](../../tests/delivery-history.spec.ts)。

从项目列表点击已保存项目，选中 home，核对 U+F001 和预览解码，实际输入 house 后停表，按 Esc 取消。连续三次后准备字体工具并交付。组合包从按钮可操作性检查到全量 ZIP 落盘计时，解压复核另计。

| 轮次 | 打开至可编辑，限 5,000 | 打开反馈 | 组合包，限 30,000 | 打包反馈 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 466 | 73 | 2,642 | 119 |
| 2 | 494 | 75 | 2,666 | 143 |
| 3 | 447 | 77 | 2,609 | 119 |

选择文件到检查完成 3,908，确认入库到已保存 881，首次准备字体工具 2,343，恢复项目 4,479。首个可见反馈分别为 65、97、254、42。所有计时中最晚反馈 258，均满足 1,000 毫秒上限。入库反馈在页面动画帧观察保存状态或导入报告，其余操作观察可见进度或完成状态。

## 核对结果

- 首批开启逐图标类、文件名前缀 `ui-` 和全库范围。关闭整个测试浏览器再重开，项目备份逐字节一致，含 10 个历史节点。搜 user 并改名后，临时定位 account 再返回，原搜索匹配 0、已选 1。
- 只排序四枚箭头并去掉 `arrow-`，得到 down、left、right、up。筛掉 left 后删除，确认框显示 4 枚中 1 枚在搜索结果外，明细为 left。整批删除再撤销一次，四枚和标记均恢复。
- 混合导入一次新增 star、按名称替换 left。搜索「首页内测 | mail」匹配 2 枚，仍选中 4 枚。快速 ZIP 只有四份无前缀的箭头 SVG，含新版 left。第二批常规交付仍有 1,000 枚。

| 两次交付比对 | 实测 |
| --- | --- |
| home | 源码编辑增加烟囱，身份与 U+F001 不变 |
| user → account | 仅改名，文件为 `ui-account.svg`，类为 `icon-account`，图形与 U+F002 不变 |
| star | 删除实心星后重建空心星，身份更新，U+F003 停用，新星为 U+F3E9 |
| mail 与其余 992 枚 | 文件名、类、码位、SVG 和同格式字形像素完全一致 |
| 四枚箭头 | 保留 U+F005 至 U+F008 的原归属，仅 left 的图形变化 |

每批解压 SVG、字体和组合包，分别核对 1,001、7、1,007 份文件的路径、库内 SVG、随包 JSON、CSS 类及示例页字符。每份字体由 fontTools 读回 1,000 个互异有效映射，再由 Edge 分别加载 TTF、OTF、WOFF、WOFF2。含两次重复组合包、接手重导及后续改图，共 40,000 次字形比对。按[首版方法](delivery-10d7373.md)比较 100 × 100 实际字形和 SVG，最低重合 95.05%，阈值 94%。未换图的 997 枚同格式像素摘要完全一致。丢改动、映射错误、旧码位转移或内部信息外发均判失败，本次未发现。

## 仅带第二份备份接手

全新配置只导入 `second/project.json`。恢复为独立项目，重下备份逐字节一致，保留完整顺序、导出设置、1,001 条码位记录和 17 个历史节点。home 的标签「首页内测」和备注「交接前核对烟囱」仍可见。「网站内测」实际下载 home、mail，「后台内测」下载 home、left。切回全部重导三包，解压后逐文件摘要均与第二批一致。第二批组合包的 `contentSha256` 为 `a23b31c46c94828fd8923b1b43bf1315a03e4e760c47379f710e269fb755fb14`。

再次加高 home 烟囱，撤销、重做、关闭重开后交付。只有 home 的图形和字形更新，另 999 枚不变。新增 extra 得到 U+F3EA，原配置备份仍与第二份一致。

## 复验

按[本地开发说明](../../README.md#本地开发)准备依赖，保持其他负载稳定，不设置 `ICONKILN_DELIVERY_BUILD` 和 `ICONKILN_HANDOFF`。每次指定新输出目录，保留原 ZIP、解压文件、项目备份、截图、逐字形记录、请求和计时。省略规模变量时，本机使用 12 枚快速样本。

```powershell
$env:ICONKILN_PORT = '4564'
$env:ICONKILN_WORKBENCH_SCALE = '1'
npm test -- --workers=1 tests/delivery-history.spec.ts --output=../proof64
```

### 单独复验接手

在包含本轮修复的工作台版本上，只提供上一步保存的 `second/project.json`。将下列路径换成该文件的实际位置，接手输出另存到新目录。保持 `ICONKILN_DELIVERY_BUILD` 未设置，使用本机预览。

```powershell
$env:ICONKILN_HANDOFF = (Resolve-Path ./second/project.json).Path
npm test -- --workers=1 tests/delivery-history.spec.ts --output=../handoff64
Remove-Item Env:ICONKILN_HANDOFF
```

独立复验按备份选择样本，支持工作台的 12 枚或 1,000 枚样本，也支持首版的 1,000 枚样本。用 `restored/evidence.json` 的三个 `contentSha256` 与原始 `second/evidence.json` 对照。单独复验不重跑前两次交付和计时。
