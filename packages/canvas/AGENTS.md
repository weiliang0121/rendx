# rendx-canvas 维护指南

将引擎绘图命令写入 Canvas 2D 上下文。

## 源码地图

| 入口                                   | 职责                                       |
| -------------------------------------- | ------------------------------------------ |
| [`renderer.ts`](./src/renderer.ts)     | 位图尺寸、状态栈、变换、路径、渐变和裁剪。 |
| [`attributes.ts`](./src/attributes.ts) | Rendx 属性到 Canvas 状态的映射。           |

## 修改约束

- 尺寸与输入坐标使用 CSS 像素，位图乘以 DPR。重置和 resize 后核对位图及上下文变换。
- 描边宽度使用 strokeWidth。整体透明度与填充或描边透明度相乘，渲染命令之间通过状态栈隔离。
- 有路径来源时复用其 Path2D；裁剪缓存须以当前路径内容为准。
- 局部重绘的清除边界向外对齐到设备像素，重放范围须覆盖实际清除区。修改后核对 [局部重绘像素](../../pixel/dirty-rect.pixel.test.ts)。

## 验证

从仓库根目录运行 `pnpm test packages/canvas/tests`。涉及真实渲染行为时运行 `pnpm test:pixel`。

| 测试                                                                                           | 覆盖内容                       |
| ---------------------------------------------------------------------------------------------- | ------------------------------ |
| [`attributes.test.ts`](./tests/attributes.test.ts)、[`canvas.test.ts`](./tests/canvas.test.ts) | 属性和低层绘制 API。           |
| [`pixel/regressions.pixel.test.ts`](../../pixel/regressions.pixel.test.ts)                     | 真实后端的透明度、渐变和裁剪。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/canvas.md) · [版本记录](./CHANGELOG.md)
