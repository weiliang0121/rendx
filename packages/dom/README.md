# @weiliang0121/rendx-dom

创建和设置 DOM/SVG 元素，并估算、截断或测量文本。

## 安装

```bash
npm install @weiliang0121/rendx-dom
```

## 用法

```ts
import { createSvgEl, setAttrs, setStyles } from '@weiliang0121/rendx-dom';

const circle = createSvgEl('circle');
setAttrs(circle, { cx: 50, cy: 50, r: 20, fill: '#0a0a0a' });
setStyles(circle, { 'pointer-events': 'none' });
```

创建元素需要浏览器 DOM。`getTextBoundingBox()` 依赖 OffscreenCanvas，无法测量时返回 `null`。

## 参考

`createSvgEl`、`setAttrs`、`setStyles`

- [使用文档](https://weiliang0121.github.io/rendx/packages/dom.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/dom/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/dom/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/dom/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
