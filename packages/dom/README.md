# @weiliang0121/rendx-dom

DOM / SVG 元素操作，以及不需要真实字体的文本尺寸估算。渲染器背后那一层。

## 安装

```bash
npm install @weiliang0121/rendx-dom
```

## 用法

```typescript
import {createSvgEl, setAttrs, setStyles} from '@weiliang0121/rendx-dom';

const circle = createSvgEl('circle');
setAttrs(circle, {cx: 50, cy: 50, r: 20, fill: '#0a0a0a'});
setStyles(circle, {'pointer-events': 'none'});
```

## 导出

camelToKebab、checkDocument、convertFontOptionsToCSS、convertSVGAttrs、createCanvasEl、createSvgEl、getSize、getSvgElByTag、getTextBoundingBox、getTextBoundingBoxByCanvas、omitText、setAttrs、setSVGAttrs、setStyles、splitText

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/dom.html>
- 包级 API 与架构说明：[`packages/dom/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/dom/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/dom>

## License

MIT © wei.liang
