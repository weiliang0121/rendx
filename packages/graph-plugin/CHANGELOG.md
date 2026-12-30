# @weiliang0121/rendx-graph-plugin

## 0.3.2

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 撤销和重做保留 Graph 分组与默认层普通节点的绘制和拾取顺序。恢复没有 Graph 数据的场景时清空旧元素，保留类型注册。卸载时摘掉插件分组，支持重新安装。

  Graph 在快照写入和读取时复制嵌套的普通对象和数组。移动节点时传回原地修改的对象也会更新图形。恢复时按缺失的类型名发出警告。依赖更新改用迭代遍历，避免循环依赖和长链导致栈溢出。

- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-engine@0.7.0

## 0.3.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-engine@0.6.1

## 0.3.0

### Minor Changes

- [`40baefb`](https://github.com/weiliang0121/rendx/commit/40baefb0d3ddd2004e557981a72326e8decf76d6) - `register()` 接受任意数据类型的元素定义，不再需要 `as never`

  `ElementDef` 是 `NodeDef<NodeBase> | EdgeDef<EdgeBase>`，而 `render` 的 data 参数在逆变位置，
  所以 `createNode<CardData>(...)` 的返回值**不能**赋给 `register(name, def: ElementDef)`——
  strictFunctionTypes 下这是个真实的类型错误，之前只能在调用处写 `graph.register('card', Card as never)`。

  新增导出 `AnyElementDef = NodeDef<any> | EdgeDef<any>`，`register()` 与内部的类型表都改用它：
  注册表本来就是「按名字查、数据由调用方给」的异构容器，类型在入口处已经丢掉。
  `ElementDef` 保留原义，想表达「默认数据类型」时仍然用它。这是宽化，调用方无需改动。

### Patch Changes

- [`0d99cdf`](https://github.com/weiliang0121/rendx/commit/0d99cdf1632b0b43b49e18cf7e09b26dac2bab6f) - `GraphPlugin` 补上 `clear()`：`app.clear()` 之后仍能继续 `add()`

  `__graph_nodes__` / `__graph_edges__` 两个分组也住在 `default` 层，`App.clear()` 会把它们
  连同别的内容一起摘掉。此前 graph 没有 `clear()`，元素表还留着、分组却已离层，于是之后每一次
  `graph.add()` 都往一个不在画上的分组里塞节点：不报错、不显示、`find()` 也查不到。

  - 新增 `clear()`：逐元素 `dispose`、清空元素表与依赖追踪，再重建两个分组挂回场景；
    `register()` 的类型定义保留（render fn 属于应用层）
  - `clear()` 与 `deserialize()` 共用 `#resetGroups()`：按名字摘掉场上同名的分组再建新的。
    `restoreFromJSON()` 会把分组当普通节点反序列化出来，那条路本来就在做同一件事
  - 事件：清掉内容时发一次不带参数的 `graph:removed`，与 `batch()` 收尾一致；
    空图重复清空不发

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

- Updated dependencies [[`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40), [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-engine@0.6.0

## 0.2.0

### Minor Changes

- [`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa) - 新增 Element Traits 系统
  - `GraphElementTraits` 接口：`draggable` / `selectable` / `connectable` / `deletable` / `positionDerived`
  - `PortResolver`：`connectable` 支持函数形式，返回端口 Graphics 列表
  - `createNode` / `createEdge` 支持 `traits` 配置项，声明元素能力
  - graph-plugin 安装时自动注册 `TraitProvider`，供其他插件通过 `app.interaction.queryTraits()` 查询
  - Node 默认 traits：`{ draggable: true, selectable: true, connectable: true, deletable: true, positionDerived: false }`
  - Edge 默认 traits：`{ draggable: false, selectable: true, connectable: false, deletable: true, positionDerived: true }`

### Patch Changes

- Updated dependencies [[`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa)]:
  - rendx-engine@0.5.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f)]:
  - rendx-engine@0.4.0

## 0.1.0

### Minor Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 新增图元素生命周期管理插件，提供 Node/Edge 两类元素的类型注册、CRUD 操作、自动分层、依赖追踪和图查询能力：
  - `createNode` / `createEdge` 工厂函数，支持自定义渲染与角色标注
  - `graphPlugin` 插件核心，集成批量操作、依赖追踪、GraphQuery 查询 API
  - Element 基础类与完整类型定义
  - 功能测试与性能基准测试

### Patch Changes

- Updated dependencies [[`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62)]:
  - rendx-engine@0.3.0
