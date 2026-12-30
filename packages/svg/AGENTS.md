# rendx-svg 维护指南

使用可跨帧复用的 SVG DOM 实现渲染器契约。

## 源码地图

| 入口                               | 职责                                       |
| ---------------------------------- | ------------------------------------------ |
| [`renderer.ts`](./src/renderer.ts) | 元素匹配、属性增量写入、定义管理与状态栈。 |

## 修改约束

- clear() 开始新一帧，flush() 结束并移除未使用元素与定义。检查空帧和第二帧的清理以及同类元素的复用。
- 裁剪、渐变、变换和透明度须与 Canvas 保持对同一引擎输入的语义一致。
- 业务 ID 由渲染器映射到独立的 DOM ID。核对同页多实例、渐变区域更新、裁剪定义复用和空帧回收，见[资源像素测试](../../pixel/resources.pixel.test.ts)。

## 验证

从仓库根目录运行 `pnpm test packages/svg/tests`。涉及真实渲染行为时运行 `pnpm test:pixel`。

| 测试                                                                                                                                                   | 覆盖内容                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| [`svg.test.ts`](./tests/svg.test.ts)、[`retained.test.ts`](./tests/retained.test.ts)、[`gradient-fallback.test.ts`](./tests/gradient-fallback.test.ts) | 元素、帧复用与渐变。          |
| [`pixel/regressions.pixel.test.ts`](../../pixel/regressions.pixel.test.ts)                                                                             | 真实 SVG 的样式、裁剪与残影。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/svg.md) · [版本记录](./CHANGELOG.md)
