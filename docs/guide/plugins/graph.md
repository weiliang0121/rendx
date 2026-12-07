# Graph：元素与依赖

图插件不负责画东西。它记录“存在哪些元素、每个元素在哪里、谁依赖谁”，并把渲染函数留给你。

## 类型注册：数据与渲染函数

```ts
import {createNode, createEdge} from '@weiliang0121/rendx-graph-plugin';

graph.register(
  'card',
  createNode<{id: string; x: number; y: number; width: number; height: number; title: string}>((ctx, data) => {
    const bg = Node.create('round', {fill: '#1f2430'});
    bg.shape.from(0, 0, ctx.width, ctx.height);
    ctx.group.add(bg);
  }),
);

graph.register(
  'edge',
  createEdge((ctx, data) => {
    const from = ctx.source?.data;
    const to = ctx.target?.data;
    if (!from || !to) return;
    // 自己算路径，自己建 Node
  }),
);
```

`createNode` 与 `createEdge` 都接受两种写法：直接给渲染函数，或者给 `{render, traits}` 对象。渲染函数拿到三样东西：`ctx.group`（元素自己的分组）、数据、`graph` 查询接口。节点的 `ctx` 还有 `width` / `height`，取自数据的同名字段，缺省为 0；边没有这两个字段，但多了 `ctx.source` / `ctx.target` 两个元素实例。

`ctx.onCleanup(fn)` 用来登记清理函数。元素更新时，插件先调用上一次登记的清理函数，再清空分组、重新执行渲染函数；`dispose()` 时也会调用一次。忘记登记不会立刻出错，但自定义事件监听或外部引用会一直留着。

## 添加、更新与移除

```ts
graph.add('card', {id: 'a', x: 80, y: 120, width: 180, height: 84, title: '开始'});
graph.get('a')?.update({x: 200, y: 160});
graph.remove('a');
```

`add()` 会为元素建一个 `Group`，节点把 `x` / `y` 写成 `group.translate`，再挂到 `__graph_nodes__` 或 `__graph_edges__` 分组；这两个分组本身挂在 `default` 层，边组先添加，所以边永远在节点下方。`layer` 可以由第三个参数覆盖，但分组只有这两个，改变量只影响序列化后的记录。

三种情况会抛错：类型没有注册、`id` 已存在、数据里没有 `id`。`id` 之后不可修改，`update({id})` 会把 `id` 字段丢掉。

更新走两条路径。`update(patch)` 里如果只改了 `x` / `y`，元素只做 `group.translate`，不重建子树；只要有一个非坐标字段变化，就重建整个分组。`update({})` 是特例：补丁为空也算“非坐标变化”，因此会重建——插件正是用它来强制重绘依赖方。

`batch(fn)` 把一串增删合并成一次 `graph:added` / `graph:removed` 通知，适合初始化或粘贴。批量期间 state 只同步一次。

## 依赖追踪

边的 `deps` 默认是 `[source, target]`。`add()` 把这对依赖登记到反向表里：节点 `a` 更新时，所有以 `a` 为依赖的边会被 `update({})` 重建。边的分组不做 `translate`，位置由渲染函数自己算；`positionDerived: true` 这个特征也在说明同一件事。

这条机制只保证“节点变了，边会重画”，不保证“重画用的数据是对的”。边渲染时读的是 `ctx.source.data`，所以节点的业务坐标必须写在数据里，而不是只改 `translate`。

## 元素特征

```ts
const portNode = createNode({
  render: (ctx, data) => {
    // ...
  },
  traits: {
    connectable: group => group.children.filter(child => child.data?.role === 'port'),
  },
});
```

角色默认值会与声明的特征合并：节点是可拖、可选、可连、可删除、位置不自派生；边是不可拖、可选、不可连、可删除、位置由两端派生。`connectable` 可以是布尔值，也可以是一个函数——连线插件拿到函数后，用它列出真正的端口节点。

`registerTraitProvider` 是插件侧的扩展点：图插件安装时注册一个，沿父链找到元素分组，再把名换成 `id`、合并默认值和声明。选择和拖拽因此不需要认识图插件，只需要问 `queryTraits`。

## 查询与序列化

查询接口有 `get`、`has`、`count`、`getIds`、`getAll`、`getNodes`、`getEdges`、`getEdgesOf(nodeId)`。它们都是同步的，直接读内部 `Map`。

`serialize()` 输出 `{elements: [{typeName, data, layer, deps}]}`，`data` 是浅拷贝。`deserialize()` 的顺序是：清理现有元素与依赖表，删掉反序列化出的两个静态分组，重建分组，先节点后边地重新 `add()`。类型没注册的元素会被跳过，并在控制台留下一条 `Cannot restore element` 警告。

渲染函数不在快照里，这是恢复必须依赖注册表的原因。反过来，如果两个版本之间改了渲染函数，旧快照仍能恢复——它只带数据。

## 边界

没有内置端口模型、边路由、自动布局、自动 id，也没有多选与剪贴板。`id` 的生成、端口的识别、边的路径都由你决定；图编辑器里的端口是 `data = {role: 'port', side}` 的圆点，边是 `bumpX` 生成的贝塞尔路径。

同名类型再次 `register()` 会覆盖定义，已经创建的元素不会重建，需要自己 `update({})`。边数据里的 `source` / `target` 在创建后修改不会生效：依赖关系是静态绑定的，要换端点只能删掉重加。

下一步可以看[选择插件](./selection)如何按元素而不是按叶子节点选中，或者直接读[图编辑器](/graph-editor)里这些类型定义是怎么写的。
