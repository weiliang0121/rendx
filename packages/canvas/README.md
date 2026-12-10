# @weiliang0121/rendx-canvas

实现 Rendx 的 Canvas 2D 渲染后端。

## 安装

```bash
npm install @weiliang0121/rendx-canvas
```

## 用法

```ts
import { CanvasRenderer } from '@weiliang0121/rendx-canvas';

const renderer = new CanvasRenderer({ width: 800, height: 600 });
renderer.setAttributes({ fill: '#2563eb', stroke: '#111827', strokeWidth: 2 });
renderer.rect(10, 20, 100, 50);
document.body.appendChild(renderer.el);
```

## 参考

常用入口为 `CanvasRenderer`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/canvas.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/canvas)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/canvas/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
