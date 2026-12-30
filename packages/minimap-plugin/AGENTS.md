# rendx-minimap-plugin 维护指南

绘制场景缩略图与视口指示框。

## 源码地图

| 入口                             | 职责                           |
| -------------------------------- | ------------------------------ |
| [`minimap.ts`](./src/minimap.ts) | 画布、包围盒、坐标换算与视口。 |

## 修改约束

- 安装依赖已挂载的 App。相机和内容变化可由宿主调用 draw()，resize() 和 clear() 触发重绘。
- 遍历非事件层，用 `renderable()` 排除隐藏节点，保留视口外的可见节点。取内容与当前画布的并集并等比缩放。

## 验证

从仓库根目录运行 `pnpm test packages/minimap-plugin/tests`。

| 测试                                                                                                               | 覆盖内容               |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| [`minimap-plugin.test.ts`](./tests/minimap-plugin.test.ts)、[`minimap-draw.test.ts`](./tests/minimap-draw.test.ts) | 绘制、位图尺寸与清理。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/minimap-plugin.md) · [版本记录](./CHANGELOG.md)
