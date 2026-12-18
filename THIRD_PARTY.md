# 第三方材料与发布检查

[网页第三方声明](public/third-party-notices.txt) 随网站发布，访问路径为 /third-party-notices.txt。声明中的条款只适用于对应组件，不授予教材或框架的使用权。

## 分发边界

- [依赖清单](licenses/dependencies.tsv) 按 package-lock.json 安装路径列明版本、许可证表达式和证据来源。覆盖不同系统的可选项，同一个包可能出现多次。format 0.2.2 的信息来自包内旧版 licenses 字段及 Readme.md。
- 框架压缩包提供源码、清单、锁文件及第三方声明。发行时不打包 node_modules。Lightning CSS 使用 MPL-2.0，Sharp 部分平台组件含 LGPL-3.0-or-later 的 libvips。若分发预装环境、容器、原生二进制或修改后的库，需另查源码提供、替换库的能力及通知义务。
- 网页包含客户端代码、样式、字体和 Pagefind 搜索资源。声明保留 Astro、Tailwind CSS、Vite 及其随附声明、Pagefind、vscode-ripgrep、KaTeX、字体和相关封装的许可文本。为保留上游通知，收录的范围可能大于浏览器实际执行的代码。
- KaTeX 的 MIT 条款适用于其代码。数学字体采用 SIL OFL 1.1，保留名称和版权来自字体内嵌 name 表。另核对 Noto Serif SC、JetBrains Mono 和霞鹜文楷屏幕版实际分片的版权记录。更换字体时请复核内嵌声明。
- 界面图标由 [Lucide](https://lucide.dev/) 的 `@lucide/astro` 提供。网页声明直接收录所安装版本的 LICENSE，含 Lucide 的 ISC 条款以及源自 Feather 的图标对应的 MIT 条款。站点图标使用「书」字图样。

## 发布前核对

核对框架包中的 LICENSE、网页声明和依赖清单。更新框架许可后需重新生成声明并重新打包。

## 更新步骤

1. 变更依赖后运行 `npm ci` 和 `npm run notices:check`。核查新增许可、依赖自身的 NOTICE 文件、图标和字体变更。锁文件字段不能代替授权原文。
2. 复核后运行 `npm run notices:update` 并检查差异。脚本不自动识别新的网页组件，新分发的材料需要手动补入 scripts/notices.mjs。主题中展示的主要许可条目由 src/lib/websiteNotices.ts 维护。
3. 构建后执行 `npm run notices:check -- --dist` 核对部署副本。部署时保留声明文件。各书另行维护教材、图片和改编来源。
