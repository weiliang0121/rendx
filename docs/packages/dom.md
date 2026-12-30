# rendx-dom

创建和修改 HTML 或 SVG 元素，按字体测量、截断和拆分文本。创建元素需要浏览器 DOM。

## 元素操作

| 函数                    | 说明                         |
| ----------------------- | ---------------------------- |
| `setAttrs(el, attrs)`   | 按原键写入属性，空值移除属性 |
| `setStyles(el, styles)` | 将驼峰样式名转成 CSS 属性名  |
| `getSize(el)`           | 获取元素尺寸                 |
| `createSvgEl(tag)`      | 创建 SVG 元素                |
| `createCanvasEl()`      | 创建 Canvas 元素             |
| `checkDocument()`       | 检查 document 可用性         |

SVG 属性可用 `setSVGAttrs()` 写入。它按 SVG 命名规则将 `strokeWidth` 映射到 `stroke-width`，保留 `viewBox` 等大小写敏感的名称。

## 文本测量

```typescript
import { getTextBoundingBox } from '@weiliang0121/rendx-dom';

const box = getTextBoundingBox({ fontSize: 14, fontFamily: 'sans-serif' }, 'Hello World');
// BoundingBox，或 null
```

`getTextBoundingBox()` 使用 `OffscreenCanvas` 的 `measureText()`。环境无法提供测量时返回 `null`，此时 `omitText()` 保留原文，`splitText()` 返回包含原文的单元素数组。

## 文本处理

| 函数                                 | 说明                                  |
| ------------------------------------ | ------------------------------------- |
| `omitText(text, w, style, position)` | 省略位置为 `start`、`middle` 或 `end` |
| `splitText(text, w, style)`          | 按词和字符边界分行，单个长词可能超宽  |
| `convertFontOptionsToCSS(font)`      | 字体配置 → CSS                        |
