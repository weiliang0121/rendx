# rendx-graph-plugin

将图节点和边的业务数据映射为场景分组，管理元素查询、位置、依赖与持久化。用法见[图插件指南](/guide/plugins/graph)。

## 类型与实例

`graphPlugin()` 创建插件。使用 `createNode(render)`、`createEdge(render)` 或对应的 `{render, traits}` 形式声明元素。

- `NodeBase` 包含 `id`、`x`、`y`，尺寸 `width` 与 `height` 可选。
- `EdgeBase` 包含 `id`、`source` 与 `target`，后两项是元素 id。
- `Element<T>` 提供 `id`、`role`、`group`、`data`、`traits`、`layer`、`deps` 和 `mounted`。使用 `update(patch)` 更新业务数据，使用 `graph.remove(id)` 把元素与图的索引一并清理。
- `GraphElementTraits` 描述元素的选择、拖拽、删除和连线资格。默认值与查询方式见 [InteractionManager](/api/interaction#元素特征)。

## 修改和查询

| 方法                                               | 说明                                                       |
| -------------------------------------------------- | ---------------------------------------------------------- |
| `register(name, def)`                              | 注册或替换类型定义，供之后创建的元素使用                   |
| `add(type, data, options?)`                        | 创建元素。可通过 `{layer, deps}` 指定内部目标分组与依赖 id |
| `remove(id)`                                       | 移除单个元素并返回是否成功                                 |
| `batch(fn)`                                        | 批量合并增加和移除通知                                     |
| `get(id)` / `has(id)`                              | 查询元素或检查存在性                                       |
| `count` / `getIds()` / `getAll()`                  | 查看元素总数、id 或实例                                    |
| `getNodes()` / `getEdges()` / `getEdgesOf(nodeId)` | 按角色或关联节点查询                                       |
| `getTraits(id)`                                    | 获取元素特征，缺失时返回 `null`                            |
| `notifyUpdate(id)`                                 | 触发登记为依赖该 id 的元素重新渲染                         |

`add()` 默认将边放入 `edgesGroup`、节点放入 `nodesGroup`。这两个分组位于 `default` 层，边组在节点组下方。指定 `options.layer: 'edges'` 使用边组，其他值使用节点组。边的依赖默认为 `[source, target]`；更换端点时移除旧边、添加新边以更新依赖索引。

## 快照与清理

`serialize()` 返回 `{elements}`，每项含 `typeName`、`data`、`layer` 和 `deps`。`deserialize()` 按已注册定义先重建节点、再重建边；缺少定义时跳过该元素并警告。`clear()` 清理元素和依赖、重建分组，保留类型定义。

## 事件与状态

`graph:added` 发送元素实例，`graph:removed` 发送移除的 id。批量结束时每类通知至多发一次，负载为空。App 的 `graph:elements` 状态持有当前元素 id 列表。
