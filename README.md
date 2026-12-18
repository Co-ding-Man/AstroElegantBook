# AstroElegantBook

[English](README.en.md)

AstroElegantBook 是基于 [Astro](https://astro.build/) 和 MDX 的开源数学与学术教材网站框架。支持 LaTeX 教材转换、语义化数学排版、章节编号、跨页引用、全文检索和中文数学无障碍阅读。

项目借鉴了 [ElegantBook](https://github.com/ElegantLaTeX/ElegantBook) 的教材设计与 LaTeX 环境约定，由社区独立维护，与 Astro 和 ElegantBook 项目均无官方隶属关系。

v0.1.0 是首个公开开发版本。不同书稿的宏和编号规则可能需要单独适配。欢迎用中文或英文反馈问题。

## 运行示例书

《初等数论拾趣》从铺砖与环形排灯出发，分三章介绍整除、最大公因数和同余。可对照[插图](public/books/sample-guide/assets/cuts.svg)、[章节源码](src/content/books/sample-guide/)与[中文读法](src/books/sample-guide/accessibility/reading.mjs)学习如何编写教材。

使用 Node.js 24、npm 和 tar。在项目根目录执行以下命令。

```sh
npm ci
npm run build:sample
npm run preview
```

编辑时运行 `npm run dev`，从书架进入示例书。单书预览以构建结果为准。全站构建使用 `npm run build`。正式部署前将 SITE_URL 设为站点的 HTTPS 根地址。

## 创建独立站点

先在框架根目录运行一次 `npm ci`。自定义封面可参考[主题示例](docs/extensions.md#自定义封面)。

在框架根目录运行以下命令。目标目录必须尚未创建。生成的站点自行保存构建包，日常构建无需框架仓库。

```sh
npm run create:site -- ../algebra algebra "代数" --reading
cd ../algebra
npm run setup
npm run build
npm run preview
```

站点配置在 `site.config.ts`，教材书号和元数据在 `book.config.ts`。添加另一本教材时，可在同级目录创建第二个工程，也可只准备其 book.config.ts 和 content/。例如在代数站点中配置两本书。

```ts
export default {
  site: 'https://example.org',
  books: ['.', '../geometry'],
  singleBook: null,
}
```

| singleBook | 根首页 | 收录范围 |
| --- | --- | --- |
| null | 书架 | books 中的所有教材 |
| 'algebra' | 代数封面 | 仅代数 |
| 'geometry' | 几何封面 | 仅几何 |

切换后重新运行 `npm run build`。书单中的目录相对站点根目录解析，书号须唯一。两种模式共用 /books/书号/ 下的章节链接。单书可另设 book.config.ts 的 base，例如 /2e/。带自定义前缀的教材加入书架前需改回默认路径，并核对正文中的绝对链接。

站点地址须使用 HTTP 或 HTTPS 根地址。独立站点的 public/ 会在所有模式下发布，public/books/ 保留给框架使用。构建保留 public/robots.txt 中的抓取规则，缺少 Sitemap 指令时自动补上站点地图地址。各书专属文件放在各自的 assets/，每本书可独立设置 theme/、accessibility/、publication/。只加载可信的工程配置和扩展。修改后重新构建，预览读取已有的 dist/。请单独备份 .framework/ 中的压缩包。

运行 `npm run test:sites` 会在临时目录创建两本书、安装依赖并连续验证三种配置。

## 在框架仓库内编写新书

运行以下命令创建一本带公式读屏选项的书，构建后打开预览。仅需原生数学时可省略 `--reading`。

```sh
npm run create:book -- odd-sums "奇数与平方数" --reading
node scripts/run-site.mjs build odd-sums
npm run preview
```

[作者指南](docs/authoring.md) 介绍正文、编号和跨页引用。[扩展接口](docs/extensions.md) 介绍主题、读屏与构建配置。完整的[示例书](src/content/books/sample-guide/) 含习题、旁注和索引。

可选的专属文件放在 src/books/书号/ 下。theme/LandingPage.astro 提供首页，theme/theme.css 定义作用于该书的样式，render.ts 提供标题及插图选项，build.mjs 可配置域名、图片说明和 Markdown 插件。reading.mjs 导出 profile、readingContext 和 notes，供构建阶段和浏览器共用。缺少读法配置时保留原生 MathML。

## 开发与分发

- packages/book-core 负责目录、编号、引用与索引。
- packages/latex-importer 提供 LaTeX 转换及原稿核对，可用 `node --import tsx packages/latex-importer/src/cli.ts --help` 查看用法。仅加载可信的本地配置和书稿。
- packages/math-reading 提供中文数学读法与结构导航。
- 用 `npm run check` 和 `npm test` 检查代码。首次运行浏览器测试前执行 `npx playwright install chromium`，随后运行 `npm run build:sample` 和 `npm run test:browser`。
- `npm run bundle` 将构建所需的框架源码和依赖锁打包到 release/，同时生成记录 SHA-256 的 framework.lock.json。请把锁文件和对应压缩包配套保存。包内不含示例正文和测试。构建教材前需提供书稿、书籍配置与资源。

## 使用版本包

首次创建独立站点请使用完整源码。已有独立站点升级时，将同一版本的 `framework-v0.1.0-<摘要>.tgz` 和 `framework.lock.json` 放入同一目录，在站点根目录执行 `npm run setup -- ../release/framework.lock.json`，按实际位置修改路径。请只使用可信来源的文件。详见[安装与升级](docs/extensions.md#独立工程安装与升级)。

## 许可

框架、各软件包和可复制的代码示例采用 [MIT](LICENSE)。

原创说明文档和 [示例教材](src/content/books/sample-guide/) 的原创正文及插图采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。推荐署名为「AstroElegantBook contributors，AstroElegantBook 项目，CC BY 4.0」。再利用时请保留原有署名和来源，附许可链接，并注明修改。文档中的代码示例按 MIT 许可处理。

使用框架编写的其他教材由其权利人另行授权。第三方材料沿用各自许可。

参阅[第三方材料与发布检查](THIRD_PARTY.md)和[贡献指南](CONTRIBUTING.md)。
