# 教材扩展接口

独立教材的主题与版本资料直接放在工程根目录的 theme/ 和 publication/，完整约定见[独立单书工程](#独立单书工程)。

下面以框架仓库中的 odd-sums 为例。正文来自 `src/content/books/odd-sums/`，下面的可选文件位于 `src/books/odd-sums/`。改动扩展后重新启动开发服务器。仅使用可信的本地代码和 MDX。

| 文件 | 入口与用途 |
| --- | --- |
| theme/LandingPage.astro | 从 Astro.props.bundle 获取 config、manifest 和 bookId，未提供时使用默认封面 |
| render.ts | 默认导出对象。compactHeaders 启用紧凑定理标题，figureAlt(pageId, src) 为 WrapFigure 提供替代文字，显式 alt 优先 |
| build.mjs | 默认导出对象。site 是单书站点地址，SITE_URL 优先。imageAlt 按图片文件名去掉扩展名匹配。remarkPlugins 是 Markdown 插件数组，框架按教材路径限定转换函数的作用范围 |
| manifest.webmanifest | 单书构建时替换默认 Web App 清单 |
| theme/Copyright.astro | 接收 bundle，生成 /books/odd-sums/copyright/ |
| publication/metadata.json | 按原字段公开在 /books/odd-sums/publication.json，只写可公开数据 |

## 主题

创建命令已把 book.config.json 的 theme 设为书号。theme/theme.css 中按该属性限定作用范围，避免书架模式影响其他教材。

```css
[data-book-theme="odd-sums"] .eb-article-title { letter-spacing: 1px; }
```

### 自定义封面

在独立教材的 `theme/LandingPage.astro` 中可以直接使用以下最小示例。页面由 Astro 在服务端生成，`@eb/site` 由框架构建时提供。

```astro
---
import { BaseLayout, BookToc, type BookSemanticBundle } from '@eb/site';
interface Props { bundle: BookSemanticBundle }
const { config, manifest, indices } = Astro.props.bundle;
---
<BaseLayout title={config.title} bookTheme={config.theme}>
  <main>
    <h1>{config.title}</h1>
    <BookToc manifest={manifest}
      mainIndexCount={indices.main.length}
      symbolIndexCount={indices.symbol.length} />
  </main>
</BaseLayout>
```

| 入口 | 用途 |
| --- | --- |
| BaseLayout、BookToc | 基础页面与目录 |
| ThemeToggle、SearchModal、ContinueReading | 主题、搜索与续读 |
| PublicationInfo、CoverEquation | 版本信息和封面公式 |
| websiteNotices() | 返回主要工具和字体的名称与许可原文，完整声明见 /third-party-notices.txt |
| bookBase、getBookHomeHref | 章节路径前缀和首页地址。单书首页为 / |
| IS_SINGLE_BOOK_MODE、renderInlineMathHtml | 当前站点模式和行内公式渲染 |

主题只从 `@eb/site` 按名称导入。框架内部文件路径可能随版本调整。教材导入规则使用 `@eb/latex-importer` 和 `@eb/book-core`，数学读法使用 `@eb/math-reading`。这些入口随本地框架包提供。

## 中文公式读屏

创建时使用 --reading，或手动添加 reading.mjs。以下三个具名导出共同启用读屏面板和静态读法文件。未配置时使用原生数学。

```js
export const profile = () => ({});
export const readingContext = (_formula, page) => ({ page });
export const notes = [];
```

profile 接收含 brief 和 page 的选项，返回教材规则。可通过 symbols 指定 Map 类型的符号读法。readingContext 在构建时接收解析树节点，在浏览器中接收 DOM 元素，需要兼容两种输入。page 取去掉末尾 /index 后的路径末段，多个章节同名小节需用 context 区分。

局部标注使用包含 page、tex、context、text 四个非空字符串的对象。readingContext 需返回含相应上下文的 context 字段。标注覆盖简读和详读。构建时检查匹配冲突和未使用的标注。阅读时优先按需加载预生成数据，文件不可用时用相同规则重新计算。

## 独立单书工程

教材根目录维护 book.config.ts，提供 id 和 metadata，可选单书路径 base（如 /2e/）。通过 create:site 创建时，域名和书单在 site.config.ts 中设置。调用方设置 SITE_BOOK、SITE_URL、SITE_BOOK_PATH 和 EB_PROJECT=1，在安装过框架的 .runtime 中运行 Astro。scripts/project.mjs 的 stageProject(root, runtime, config) 接受绝对路径，按以下约定准备构建副本。

- content/ 提供正文与 book.config.json。没有该文件时从 config.metadata 和 id 生成。import-lock.json 放在工程根目录。
- assets/ 映射到版次下的 assets/。public/ 补充或覆盖站点公共文件。
- theme/、publication/ 和 accessibility/ 直接放在教材根目录。主题组件通过 @eb/site 引入框架提供的组件和函数。compactHeaders 由教材配置给出。
- accessibility/reading.mjs 提供读法，accessibility/image-alt.mjs 导出 imageAlt，accessibility/figure-alt.ts 导出 figureAlt。publication/remark.mjs 默认导出插件数组。
- 构建产物写入教材根目录 dist/。框架内的多书项目默认仍按 /books/书号/ 生成路由。

## 构建包

在框架仓库运行 npm run bundle。release/framework.lock.json 记录本次压缩包名称和 SHA-256。保留对应的原包，重新打包的摘要可能变化。包内包括创建命令和构建源码，示例、测试及开发文档留在框架仓库。

## 独立工程安装与升级

在框架仓库执行 `npm run bundle`，然后在教材根目录执行以下命令。

```sh
npm run setup -- ../AstroElegantBook/release/framework.lock.json
npm run build
```

指定的锁文件和压缩包应放在同一目录，且来自可信来源。安装器校验 SHA-256，缓存压缩包，安装依赖成功后才更新教材的 framework.lock.json。普通重装执行 `npm run setup`，使用教材已锁定的版本。安装时关闭本地预览，避免文件占用。

解压或依赖安装报错时会尝试恢复原运行环境。强制中断后若存在 .framework/previous-runtime，请先检查并恢复原环境。构建和内容校验是单独的步骤，失败时可用之前保存的兼容锁文件与配套压缩包重新执行上述命令。升级跨越启动脚本接口变更时，需要同步恢复对应的 site.mjs 和 scripts/framework.mjs。
