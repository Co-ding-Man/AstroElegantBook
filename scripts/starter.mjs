import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function writeStarter(content, extensions, reading) {
  mkdirSync(join(content,'ch-01'), { recursive:true });
  writeFileSync(join(content,'ch-01/index.mdx'), `---
title: 从奇数到平方数
role: chapter
chapter: 1
order: 1
---

把 $1$、$3$、$5$ 个小方块依次围成更大的正方形。每次增加的一圈有多少个小方块？

<Theorem id="odd-sum" title="前几个奇数的和">
  前 $n$ 个正奇数之和等于 $n^2$。
</Theorem>

<Proof>
  边长从 $k-1$ 增至 $k$ 时，方块数增加 $k^2-(k-1)^2=2k-1$。
  从 $k=1$ 累加到 $n$ 即得结论。
</Proof>

## 试一试

用 <Ref target="odd-sum" variant="full" /> 计算前十个正奇数之和。
`);
  if (reading) {
    mkdirSync(extensions, {recursive:true});
    writeFileSync(join(extensions, 'reading.mjs'), `export const profile = () => ({});
export const readingContext = (_formula, page) => ({ page });
export const notes = [];
`);
  }
}
