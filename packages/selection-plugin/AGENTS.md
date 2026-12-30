# rendx-selection-plugin 维护指南

处理点选、悬停、框选及覆盖层。

## 源码地图

| 入口                                                               | 职责                                 |
| ------------------------------------------------------------------ | ------------------------------------ |
| [`selection.ts`](./src/selection.ts)、[`types.ts`](./src/types.ts) | 交互状态、事件、选框与自定义覆盖层。 |
| [`bbox.ts`](./src/bbox.ts)                                         | 分组与节点范围。                     |

## 修改约束

- 以 hitDelegate 解析逻辑目标，再按 selectable trait 过滤。框选优先级为 5，保留对拖拽与连线状态的兼容读取。
- selection 层在画布坐标中绘制。默认选框按需扩池，使用 display 控制显隐；自定义覆盖层由返回节点集合决定。
- 视图变化与拖拽会刷新 overlay。clear() 和 dispose() 须处理状态、锁、监听和临时节点。卸载时只摘除自己创建的组与框选矩形，保留共享层上的 Connect 预览线。

## 验证

从仓库根目录运行 `pnpm test packages/selection-plugin/tests`。

| 测试                                                           | 覆盖内容                               |
| -------------------------------------------------------------- | -------------------------------------- |
| [`selection-plugin.test.ts`](./tests/selection-plugin.test.ts) | 点击、框选、委托、覆盖层、互斥与清理。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/selection-plugin.md) · [版本记录](./CHANGELOG.md)
