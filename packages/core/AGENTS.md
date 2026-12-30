# rendx-core 维护指南

提供共享类型、渲染器契约和通用工具函数。

## 源码地图

| 入口                                                     | 职责                                         |
| -------------------------------------------------------- | -------------------------------------------- |
| [`types/`](./src/types/)                                 | 坐标、矩阵、渐变、裁剪与 IGraphicsRenderer。 |
| [`guards/`](./src/guards/)、[`helpers/`](./src/helpers/) | 类型判断、数值、数组、格式化和调度工具。     |

## 修改约束

- 保持基础包零运行时依赖。领域类型留在所属包，共享类型由实际跨包调用决定。
- 渲染契约变化须同时检查 Canvas、SVG、引擎的命令派发和测试渲染器。
- `defaultsDeep()` 在对象默认值处递归，分组字段可能与内置属性重名。无 DOM 的环境也能调用 `isHTMLElement()`。逐笔透明度换算见 [paint.ts](./src/helpers/paint.ts) 和[测试](./tests/paint.test.ts)。

## 验证

从仓库根目录运行 `pnpm test packages/core/tests`。

| 测试                                                                                                                                         | 覆盖内容                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| [`core.test.ts`](./tests/core.test.ts)、[`helpers.test.ts`](./tests/helpers.test.ts)、[`helpers-edge.test.ts`](./tests/helpers-edge.test.ts) | 工具函数、刻度与边界输入。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/core.md) · [版本记录](./CHANGELOG.md)
