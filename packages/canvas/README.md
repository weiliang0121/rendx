# @weiliang0121/rendx-canvas

Canvas2D 渲染器：实现 `IGraphicsRenderer`。属性名到 Canvas 状态的映射就在这一层。

## 安装

```bash
npm install @weiliang0121/rendx-canvas
```

## 用法

```typescript
import {CanvasRenderer} from '@weiliang0121/rendx-canvas';

const renderer = new CanvasRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#171717', lineWidth: 2});
renderer.rect(10, 20, 100, 50); // 几何走参数，不走属性
```

## 导出

CanvasRenderer

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/canvas.html>
- 包级 API 与架构说明：[`packages/canvas/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/canvas/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/canvas>

## License

MIT © wei.liang
