# rendx-shape 维护指南

将基础形状、极坐标几何、数据图形和符号写为 Path 命令。

## 源码地图

| 入口                                                                               | 职责                                   |
| ---------------------------------------------------------------------------------- | -------------------------------------- |
| [`factory.ts`](./src/factory.ts)                                                   | createShape 与形状选项的分派。         |
| [`primitives/`](./src/primitives/)、[`polar/`](./src/polar/)                       | 基础图形、圆角、弧、扇形和环。         |
| [`data/`](./src/data/)、[`symbols/`](./src/symbols/)、[`general/`](./src/general/) | 折线、面积、统计几何、符号和通用组件。 |

## 修改约束

- 生成器向调用方提供的 Path 追加命令。变更统一工厂时保持类型与直接生成器的输入一致。
- 极坐标参数使用弧度。圆角、间距和退化几何须保持路径有效，面积的上下边界方向须保持闭合。
- 扇形的 `padAngle` 是角度间隙。图表 `arc` 的等宽缝由[图表标记](../chart-plugin/src/mark/arc.ts)处理。保持输入参数可复用。

## 验证

从仓库根目录运行 `pnpm test packages/shape/tests`。

| 测试                                                                                                                                                                                                                   | 覆盖内容                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| [`factory.test.ts`](./tests/factory.test.ts)、[`shape.test.ts`](./tests/shape.test.ts)、[`polar.test.ts`](./tests/polar.test.ts)、[`data.test.ts`](./tests/data.test.ts)、[`symbols.test.ts`](./tests/symbols.test.ts) | 工厂、路径、边界输入与符号。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/shape.md) · [版本记录](./CHANGELOG.md)
