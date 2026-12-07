---
'rendx-dom': patch
'rendx-gradient': patch
'rendx-engine': patch
---

三处「查表失败被当成算术错误」的修正

- `getTextBoundingBoxByStatic()`：三张字体表目前都只有键名、没有字形数据，取
  `fontMap[char][i]` 会抛 `TypeError: Cannot read properties of undefined`。现在换成
  `Font map "pingfang sc" has no glyph data for "中".`——说得清是「没有数据」而不是宽度算错。
  注意这意味着在没有 Canvas 的环境里它仍不可用（没有数据就是没有），只是错误可读了。
- `createSVGGradient()`：渐变 DSL 里颜色写成 `'#000'`，解析时把引号一起留进了
  `stop-color`。带引号的值浏览器当无效色，DSL 写法的渐变每个色标都退回默认黑。
  现在去掉首尾单引号。
- `ClipBoxTransform.interpolate()`：没调过 `box()` 时 `#generatePath()` 会提前返回，
  紧接着却去读还空着的内部 Path，抛 `Cannot read properties of null`。现在没有包围盒就直接返回。
