# 从第一章到可检索的网站

本文以框架仓库内的书为例。独立站点请先按 [README](../README.md#创建独立站点) 创建工程，编辑根目录的 book.config.ts 和 content/，可直接使用下文的小节示例。

在装好 Node.js 24 的环境中进入框架仓库或解压后的框架包。首次运行 `npm ci`，然后创建教材。

```sh
npm run create:book -- odd-sums "奇数与平方数" --reading
node scripts/run-site.mjs dev odd-sums
```

书号用于目录、链接和本地阅读偏好，以小写英文字母开头，后续可用小写字母、数字和连字符。命令遇到同名书稿、扩展或资源目录时退出。已创建的书直接运行第二行。编辑完毕后停止开发服务器。

## 添加一节

编写 `src/content/books/odd-sums/book.config.json` 中的 authors 数组，保留与目录一致的 id。现有 `ch-01/index.mdx` 定义了标识为 odd-sum 的定理。在同一目录新建 `s-01.mdx`。

```mdx
---
title: 由面积求和
role: section
chapter: 1
section: '1.1'
order: 2
---

用 <Ref target="odd-sum" variant="full" /> 验证 $1+3+5=9$。

<Example title="增加一圈">
  将边长从 $3$ 扩大到 $4$，需补上 $4^2-3^2=7$ 个小方块。
</Example>
```

同一书中给每个引用目标分配唯一标识。保留标识即可在调整章节顺序后继续自动生成引用。用 order 设置顺序，章号用整数，节号用带引号的字符串。配图放在 public/books/odd-sums/，引用路径从 /books/odd-sums/ 开始。说明图形传达的数学关系，正文已经完整解释的装饰图可用空 alt。

## 检查与发布

```sh
node scripts/run-site.mjs build odd-sums
npm run preview
```

检查目录顺序、跨页引用、公式和搜索。开启读屏选项时，在阅读设置切换中文简读和原生数学。开发服务器不生成 Pagefind 索引。单书和书架构建共用 dist，每次切换都需重建。正式构建前设置 SITE_URL，核对 dist/robots.txt 与站点地图，只部署成功构建的 dist。单书构建仍复制 public/books 之外的公共文件，请勿把私人资料放在 public。

## TeX 导入与来源记录

导入器根据教材目录推断书号。页头使用 label 及额外的 rawLabels，正文用 id，原标签不同且参与引用时保留 rawLabel。手写 MDX 无需提供 TeX 行号。

导入目录中的 source-map.json 以页号为键记录源文件，blocks 数组保留 ElegantBook 定理类环境的类型、起始行及可用的标签。行号相对解析输入，单文件切片或预处理可能产生偏移。该文件供本地编辑查阅，可随导入重新生成。校验器从 import-lock.json 读取来源和摘要，来源缺失时会报错。
