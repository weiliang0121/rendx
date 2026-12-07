# rendx-interpolate 维护指南

提供标量、颜色、向量、角度与仿射矩阵插值。

## 源码地图

| 入口                                                                                         | 职责                   |
| -------------------------------------------------------------------------------------------- | ---------------------- |
| [`number.ts`](./src/number.ts)、[`color.ts`](./src/color.ts)、[`vector.ts`](./src/vector.ts) | 各数据形态的插值。     |
| [`matrix.ts`](./src/matrix.ts)、[`value.ts`](./src/value.ts)                                 | 仿射变换与通用值分派。 |

## 修改约束

- 矩阵插值须保持分解、重组及角度语义。核对反射、方向跨界与端点。
- 通用值分派遵循既有支持类型和回退规则。检查起止值与中间值的输出格式。

## 验证

从仓库根目录运行 `pnpm test packages/interpolate/tests`。

| 测试                                                                                             | 覆盖内容                       |
| ------------------------------------------------------------------------------------------------ | ------------------------------ |
| [`interpolate.test.ts`](./tests/interpolate.test.ts)、[`matrix.test.ts`](./tests/matrix.test.ts) | 数值、颜色、向量、角度和矩阵。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/interpolate.md) · [版本记录](./CHANGELOG.md)
