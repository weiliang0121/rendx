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
import {getTextBoundingBox} from '@weiliang0121/rendx-dom';

const box = getTextBoundingBox({fontSize: 14, fontFamily: 'sans-serif'}, 'Hello World');
// BoundingBox，或 null
```

只有一条路：`OffscreenCanvas` + `measureText()`。**没有静态字体表兜底**，环境不支持时返回 `null`——
本包不内置任何字体宽度数据，量不出来就明说量不出来。`omitText` / `splitText` 碰到 `null` 会原样
返回文本，不截断也不折行。

## 文本处理

| 函数                                 | 说明           |
| ------------------------------------ | -------------- |
| `omitText(text, w, style, position)` | 溢出省略       |
| `splitText(text, w, style)`          | 按宽度换行     |
| `convertFontOptionsToCSS(font)`      | 字体配置 → CSS |
