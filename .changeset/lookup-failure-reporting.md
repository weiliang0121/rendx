---
'@weiliang0121/rendx-dom': patch
'@weiliang0121/rendx-gradient': patch
'@weiliang0121/rendx-engine': patch
---

三处「失败被当成别的错误」的修正

- `rendx-dom` 删掉静态字体表兜底：`getTextBoundingBoxByStatic()` 与 `fonts/` 下三张表
  只有键名、没有字形数据，任何真实文本走进去都只能抛错。`getTextBoundingBox()` 现在在
  没有 `OffscreenCanvas` 的环境（Node / SSR）直接返回 `null`；`omitText()` / `splitText()`
  量不出宽度就原样返回，不截断也不折行。
- `createSVGGradient()`：渐变 DSL 里颜色写成 `'#000'`，解析时把引号一起留进了
  `stop-color`。带引号的值浏览器当无效色，DSL 写法的渐变每个色标都退回默认黑。
  现在去掉首尾单引号。
- `ClipBoxTransform.interpolate()`：没调过 `box()` 时 `#generatePath()` 会提前返回，
  紧接着却去读还空着的内部 Path，抛 `Cannot read properties of null`。现在没有包围盒就直接返回。
