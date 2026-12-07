# @weiliang0121/rendx-svg

SVG 渲染器：实现同一套 `IGraphicsRenderer`，输出真实 DOM，便于导出与调试。

## 安装

```bash
npm install @weiliang0121/rendx-svg
```

## 用法

```typescript
import {SvgRenderer} from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#171717'});
renderer.circle(50, 60, 25);
```

## 导出

SvgRenderer

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/svg.html>
- 包级 API 与架构说明：[`packages/svg/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/svg/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/svg>

## License

MIT © wei.liang
