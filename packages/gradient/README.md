# @weiliang0121/rendx-gradient

渐变解析与生成：一份渐变描述同时产出 Canvas 的 `CanvasGradient` 和 SVG 的 `<linearGradient>`。

## 安装

```bash
npm install @weiliang0121/rendx-gradient
```

## 用法

```typescript
import {createCanvasGradient, createSVGGradient} from '@weiliang0121/rendx-gradient';

const options = {
  type: 'linear',
  direction: [0, 0, 1, 0], // 左 → 右
  stops: [
    {offset: 0, color: '#f5f5f5'},
    {offset: 1, color: '#171717'},
  ],
};

createCanvasGradient(ctx, options);
createSVGGradient(options);
```

## 导出

createCanvasGradient、createSVGGradient

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/gradient.html>
- 包级 API 与架构说明：[`packages/gradient/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/gradient/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/gradient>

## License

MIT © wei.liang
