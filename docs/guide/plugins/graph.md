# Graph：元素与依赖

Graph 将业务节点和边映射为场景分组。节点有稳定 id 和坐标，边记录两端的元素 id，具体图形由类型定义的渲染函数创建。

## 声明元素类型

使用 `createNode(render)` 或 `createNode({render, traits})` 声明节点；用 `createEdge()` 声明边。渲染函数依次收到上下文、元素数据与图查询接口。上下文中常用的字段：

| 渲染对象 | 上下文                                   |
| -------- | ---------------------------------------- |
| 节点     | `group`、`width`、`height`、`onCleanup`  |
| 边       | `group`、`source`、`target`、`onCleanup` |

节点使用分组局部坐标；边通常从两端元素数据计算路径。需要释放外部监听等资源时，通过 `ctx.onCleanup(fn)` 登记，子树重建或释放时调用。

## 添加与更新

调用 `graph.register(name, definition)` 后，用 `graph.add(name, data)` 添加元素。节点数据包含 `id`、`x`、`y`；边数据包含 `id`、`source`、`target`。类型缺失或 id 重复会抛错。

`element.update({x, y})` 可以复用节点子树并平移分组。其他补丁会重建子树，`update({})` 可主动触发重建。坐标改动通过元素数据写入，才能触发依赖边重算。更换边端点时移除后重新添加，以同步更新依赖索引。

## 接入交互与快照

通过 `traits` 声明选择、拖拽和连线能力。Graph 为元素分组提供特征。Selection 和 Drag 可用 `hitDelegate` 把命中的叶子映射到分组，再由 `queryTraits()` 查询。Connect 自行沿父链查找元素。

需要恢复图元素时，先安装插件并注册对应类型，再调用 `app.restoreFromJSON()`。快照保存元素数据和依赖，插件在恢复时按定义重新生成图形。替换同名定义只会影响之后创建的元素；已有元素继续持有创建时的定义。

[交互图编辑器教程](/guide/interactive-editor)包含端口和边的完整写法。查询、批处理、事件和状态见 [Graph 包参考](/packages/graph-plugin)。
