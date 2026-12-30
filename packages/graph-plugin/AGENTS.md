# rendx-graph-plugin 维护指南

管理图元素定义、节点位置、边依赖、交互特征与恢复。

## 源码地图

| 入口                                                                                           | 职责                                       |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| [`graph.ts`](./src/graph.ts)                                                                   | 元素注册、依赖索引、批处理、trait 和快照。 |
| [`element.ts`](./src/element.ts)、[`create.ts`](./src/create.ts)、[`types.ts`](./src/types.ts) | 渲染回调、节点实例、复合图形与公共类型。   |

## 修改约束

- 节点与边分组挂在 default 层。只有 `layer` 为 `edges` 时挂到边组，其他名称进入节点组。trait 提供者以元素分组的对象身份匹配目标。
- 位置更新可直接平移节点分组，其他更新重建子树。依赖在创建元素时索引，改变端点时移除后重新添加。
- 恢复前须注册元素类型。缺少类型时按类型名警告，恢复已注册的元素。恢复已有分组应保留原位和变换，缺少图数据时清空旧元素。对照 `restore.test.ts` 和 `pixel/graph-restore.pixel.test.ts` 核对队列、像素与命中。
- `clear()` 保留类型表，卸载仅摘除本实例的分组。释放元素时执行渲染回调登记的清理函数。

## 验证

从仓库根目录运行 `pnpm test packages/graph-plugin/tests`。

| 测试                                                                                                                               | 覆盖内容                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| [`element.test.ts`](./tests/element.test.ts)、[`traits.test.ts`](./tests/traits.test.ts)、[`clear.test.ts`](./tests/clear.test.ts) | 元素生命周期、依赖、trait 和清空。 |
| [`restore.test.ts`](./tests/restore.test.ts)                                                                                       | 场景恢复、缺失类型与分组顺序。     |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/graph-plugin.md) · [版本记录](./CHANGELOG.md)
