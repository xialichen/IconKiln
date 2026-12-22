# 让浏览器承担图标管理与交付

图铸首版以固定 HTTPS 静态站点交付，项目保存在当前浏览器，SVG 和字体在本机处理。模型服务中断时用户仍可维护项目和重新交付，代价是换设备需要项目备份，首次导出字体要等待转换工具加载。浏览器只直连用户指定且允许网页调用的模型服务，避免让图铸托管方接触凭据和项目内容。

[首版各项处理在哪里运行，采用什么技术栈和部署方式？](https://github.com/xialichen/IconKiln/issues/13#issuecomment-7698990637) · [Edge 复验记录](https://github.com/xialichen/IconKiln/blob/dd7e1cf75a62497194e3270aa9d500f01cac57b9/docs/research/browser-runtime/README.md)
