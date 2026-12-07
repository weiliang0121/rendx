# rendx-grid-plugin 维护指南

在独立背景 Canvas 上绘制像素坐标中的点阵。

## 源码地图

| 入口                       | 职责                         |
| -------------------------- | ---------------------------- |
| [`grid.ts`](./src/grid.ts) | 配置、位图尺寸、绘制与安装。 |

## 修改约束

- 安装使用 App 的挂载容器。背景不受场景矩阵变换。
- 每次 resize 按最新尺寸重建位图并更新绘制范围；释放时移除 Canvas。

## 验证

从仓库根目录运行 `pnpm test packages/grid-plugin/tests`。

| 测试                                                                                                   | 覆盖内容                     |
| ------------------------------------------------------------------------------------------------------ | ---------------------------- |
| [`grid-plugin.test.ts`](./tests/grid-plugin.test.ts)、[`grid-draw.test.ts`](./tests/grid-draw.test.ts) | 安装、配置、绘制及尺寸更新。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/grid-plugin.md) · [版本记录](./CHANGELOG.md)
