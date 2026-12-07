# rendx-curve 维护指南

将点集转换为 Path 指令，供折线、面积和独立路径生成使用。

## 源码地图

| 入口                         | 职责                                |
| ---------------------------- | ----------------------------------- |
| [`curve.ts`](./src/curve.ts) | Curve 类型、各插值函数与 curveMap。 |

## 修改约束

- 曲线向调用方的 Path 追加命令，按 start 参数衔接上边界与下边界。
- 处理空数组、单点与重复坐标。Cardinal、Catmull–Rom 的参数由工厂配置。

## 验证

从仓库根目录运行 `pnpm test packages/curve/tests`。

| 测试                                                                                         | 覆盖内容                       |
| -------------------------------------------------------------------------------------------- | ------------------------------ |
| [`curve.test.ts`](./tests/curve.test.ts)、[`curve-edge.test.ts`](./tests/curve-edge.test.ts) | 路径形状、退化点集和有限坐标。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/curve.md) · [版本记录](./CHANGELOG.md)
