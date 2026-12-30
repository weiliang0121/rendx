# rendx-dom 维护指南

为渲染器和调用方提供 DOM、SVG 元素操作与文本辅助。

## 源码地图

| 入口                                                                                         | 职责                                  |
| -------------------------------------------------------------------------------------------- | ------------------------------------- |
| [`element.ts`](./src/element.ts)                                                             | DOM/SVG 元素与属性操作。              |
| [`measure.ts`](./src/measure.ts)、[`canvas.ts`](./src/canvas.ts)、[`font.ts`](./src/font.ts) | 文本尺寸估算、Canvas 测量与字体处理。 |
| [`omit.ts`](./src/omit.ts)、[`split.ts`](./src/split.ts)                                     | 截断与分行。                          |

## 修改约束

- 字宽估算与 Canvas 字宽测量服务于不同场景，调用点应按运行环境选择。
- 变更 SVG 属性映射时核对驼峰、连字符及命名空间约定。
- `setSVGAttrs()` 保留 `viewBox` 等大小写敏感的 SVG 属性。没有 OffscreenCanvas 时测量返回 `null`，截断与分行保留原文。

## 验证

从仓库根目录运行 `pnpm test packages/dom/tests`。

| 测试                                                                                                                       | 覆盖内容                 |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| [`dom.test.ts`](./tests/dom.test.ts)、[`measure.test.ts`](./tests/measure.test.ts)、[`text.test.ts`](./tests/text.test.ts) | 属性、估算、截断和换行。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/dom.md) · [版本记录](./CHANGELOG.md)
