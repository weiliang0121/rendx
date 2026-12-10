# rendx-dom

DOM / SVG 元素操作工具集与文本测量功能。

## 元素操作

| 函数                    | 说明                 |
| ----------------------- | -------------------- |
| `setAttrs(el, attrs)`   | 设置元素属性         |
| `setStyles(el, styles)` | 设置元素样式         |
| `getSize(el)`           | 获取元素尺寸         |
| `createSvgEl(tag)`      | 创建 SVG 元素        |
| `createCanvasEl()`      | 创建 Canvas 元素     |
| `checkDocument()`       | 检查 document 可用性 |

## 文本测量

```typescript
import { getTextBoundingBox } from '@weiliang0121/rendx-dom';

const box = getTextBoundingBox({ fontSize: 14, fontFamily: 'sans-serif' }, 'Hello World');
// BoundingBox，或 null
```

`getTextBoundingBox()` 使用 `OffscreenCanvas` 的 `measureText()`。环境无法提供测量时返回 `null`，此时 `omitText()` 保留原文，`splitText()` 返回包含原文的单元素数组。

## 文本处理

| 函数                                 | 说明           |
| ------------------------------------ | -------------- |
| `omitText(text, w, style, position)` | 溢出省略       |
| `splitText(text, w, style)`          | 按宽度换行     |
| `convertFontOptionsToCSS(font)`      | 字体配置 → CSS |
