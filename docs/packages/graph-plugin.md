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

`add()` 默认将边放入 `edgesGroup`、节点放入 `nodesGroup`。这两个分组位于 `default` 层，初始时边组在节点组下方。指定 `options.layer: 'edges'` 使用边组，其他值使用节点组。

边的依赖默认为 `[source, target]`。传入 `options.deps` 可以覆盖默认值。依赖在添加时登记，更换端点时需要移除旧边再添加新边。有向图中的双向边和自环都可以正常使用。

只移动节点时传入 `update({ x, y })` 即可复用子树。原地修改嵌套对象后，请把相应字段传回 `update()`。例如 `update({ x, config })` 会同时更新位置和图形，即使 `config` 仍是原来的对象。

一次 `update()` 触发一轮重绘。没有循环依赖时，上游先更新，多条路径指向的同一元素只重绘一次。显式 `deps` 也允许构成环，遇到本轮已访问过的元素就停止沿该路径传播。插件不会反复计算环内元素直到结果稳定。

## 快照与清理

`serialize()` 返回 `{elements}`，每项含 `typeName`、`data`、`layer` 和 `deps`。写入和读取快照时都递归复制普通对象和数组，包括透明代理暴露的可枚举字段。原地更新嵌套对象或数组后仍可撤销，同一份快照也可以反复恢复。函数和类实例在内存中仍按引用保留，内部变化无法撤销。要保存文档，请使用可序列化为 JSON 的普通业务数据。

恢复前先用 `register()` 注册快照需要的类型。`deserialize()` 先重建节点再重建边，跳过未注册的元素，每个缺少的类型在本次恢复中警告一次。应用若要求整份文档都能恢复，可在调用 `app.restoreFromJSON()` 前，将 `snapshot.plugins?.graph?.elements` 中的 `typeName` 与应用注册的类型名逐一核对，发现缺项就停止导入。

`app.restoreFromJSON()` 保留默认层中两个分组的位置、变换与可见性。快照没有 Graph 数据时，插件清空旧元素、依赖和 `graph:elements`，保留类型定义并挂载空分组。随后可以直接添加元素。

`graph.clear()` 清理元素和依赖、重建分组，保留类型定义。`app.unuse(graph)` 会摘掉本插件的两个分组并清空类型定义。重新安装后需要重新注册类型。

## 事件与状态

`graph:added` 发送元素实例，`graph:removed` 发送移除的 id。批量结束时每类通知至多发一次，负载为空。App 的 `graph:elements` 状态持有当前元素 id 列表。
