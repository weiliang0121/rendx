# 插件的作用边界

Rendx 的插件系统只解决一件事：把“应用层的动作”从引擎里分出来，同时保证这些动作仍然写在同一张场景图上。

插件不引入新的绘制概念。图插件的元素是 `Group` 里放几个 `Node`，选择插件的选框是 `selection` 层上的矩形，连线插件的预览线是一个隐藏的 `path` 节点。它们调用的是 `Node.create`、`group.add`、`translate`、`app.requestRender()` 这些引擎原生 API，没有一层“插件专用”的抽象。

## 一个插件由什么组成

```ts
interface Plugin {
  name: string;
  state?: {key: string; description: string; initial: unknown}[];
  layers?: {name: string; zIndex?: number}[];
  install(app: App): void;
  resize?(width: number, height: number): void;
  serialize?(): Record<string, unknown>;
  deserialize?(data: Record<string, unknown>): void;
  clear?(): void;
  dispose?(): void;
}
```

`app.use()` 做四件事：同名插件跳过并 `console.warn`；把 `state` 声明写进中央 state 表（同名 key 已被别的插件声明就直接抛错）；按 `zIndex` 排序后逐个 `acquireLayer`（有则复用，无则创建，值冲突往上挪）；最后调用 `install(app)`。

`dispose()` 时反过来，按注册顺序调用每个插件的 `dispose`，再清理总线、state 和层。插件里挂到 `window` 或容器上的监听器要自己在这里摘掉——引擎不会替你做。

`clear` 是这两个之间的一档：`app.clear()` 清完全部层之后逐个调。层里的节点已经没了，插件手里那些常驻节点（选框 / 提示框 / 预览线这类池化对象）引用随之失效，要在这里丢掉、下次按需重建。`dispose` 不经过它——插件马上就要被释放，没必要先重建一遍。

各插件清到什么程度：

| 插件        | `clear()` 做什么                                                            | 不清什么                                       |
| ----------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| `graph`     | 逐元素 `dispose`、清空元素表与依赖追踪，把两个场景分组重新挂回 `default` 层 | 类型注册（`register` 的 render fn 属于应用层） |
| `selection` | 清选中集 / 悬停态 / 拖拽标记，重建覆盖层容器                                | 用户的节点                                     |
| `connect`   | 取消进行中的连接，丢掉纯引擎模式的连线与预览线引用                          | 你自己保留的 edge 元素                         |
| `chart`     | 重建 cells / guides / 过渡状态并立即重画                                    | `spec` 与数据（下一帧仍按同一份 spec 画）      |
| `minimap`   | 立刻重画一次：场景空了，缩略图也跟着空                                      | —                                              |

没实现 `clear` 的四个，都是「清了也不会留下错位状态」的：

- `history` 不清撤销栈。`app.clear()` 本身不是可撤销操作，要让它可以被撤销就先 `push()` 再 `clear()`——快照里存的是 JSON，`undo()` 不依赖已经被掉的节点对象。
- `drag` 只在拖拽过程中持有目标。`clear()` 发生在拖拽中，手势会失去目标，所以不要在拖拽中清屏。
- `zoom` 只改 `scene` 的变换，清场景不影响它。
- `grid` 画的是与内容无关的静态网格，场景空了也照旧铺满画布。

`state` 与 `layers` 是声明，不是请求。写入未声明的 key 会抛错，这一点比“静默忽略”更难写错，也更难在运行时热插拔：插件名和 key 名都是隐式契约。

## 装之前先 mount

网格、缩略图、缩放三个插件要访问 `app.container`。在 `app.mount(container)` 之前调用 `use()`，三个插件都会直接抛错，报的是同一句 `App must be mounted before calling use()`；不会静默变成「少绑一半监听」。选择、拖拽、连线、图、历史只依赖场景与事件层，顺序上更宽松，但仍建议统一先 mount。

安装顺序几乎没有影响，也没有「哪个必须先装」的依赖。两处容易误会的地方：`grid` 把 canvas 插到容器的第一个子元素、`z-index` 又是 -1，所以哪怕晚装也仍在所有渲染层下面；`selection` 与 `connect` 都声明了 `selection` 层，`app.use()` 先按声明 `acquireLayer`（有则复用）再调 `install`，先装的那个创建它、后装的复用同一层——`connect` 不依赖 `selection` 先装。

## 协作的三种方式

第一种是通道锁。拖拽、连线、框选都注册在 `pointer-exclusive` 上，优先级分别是 10、15、5。谁先拿到锁，另外两个在 `pointerdown` 里就直接返回；连线可以在端口上抢占拖拽，反过来不行。

第二种是元素特征。图插件安装时注册一个 `TraitProvider`，其他插件用 `interaction.queryTraits(target)` 问“这个元素能不能拖、能不能选、能不能连”。`selectable: false` 会让选择插件直接放弃，`draggable: false` 会让拖拽插件放弃，不需要任何硬编码的类名判断。

第三种是事件总线。插件把发生的事发成纯信号或轻量负载，业务侧用 `app.bus.on()` 订阅。内置事件如下：

| 事件                                                                     | 发出者   | 负载要点                               |
| ------------------------------------------------------------------------ | -------- | -------------------------------------- |
| `graph:added` / `graph:removed`                                          | 图插件   | 元素实例 / 元素 id                     |
| `selection:change`                                                       | 选择插件 | `added`、`removed`、当前选中列表       |
| `selection:hover-change`                                                 | 选择插件 | `current`、`previous`                  |
| `drag:start` / `drag:move` / `drag:end`                                  | 拖拽插件 | 目标列表、增量、首尾位置快照           |
| `drag:cancel`                                                            | 拖拽插件 | 目标列表（按 Escape 取消时）           |
| `connect:start` / `connect:move` / `connect:complete` / `connect:cancel` | 连线插件 | 起点、当前光标、吸附目标、完成时的两端 |
| `connect:edge-created`                                                   | 连线插件 | 只在纯引擎模式（自己画 line）时发出    |
| `zoom:change`                                                            | 缩放插件 | 当前缩放与平移                         |

没有统一的“事务”事件。一次拖拽改动的是数据，是否写历史由你在 `drag:start` 里决定；一次连线生成的是元素，是否合并进批量操作由你在 `connect:complete` 里决定。

## 八个插件各自回答什么

| 插件                     | 包                       | 声明的层                            | state keys                                 | 它先回答的问题                 |
| ------------------------ | ------------------------ | ----------------------------------- | ------------------------------------------ | ------------------------------ |
| [Graph](./graph)         | `rendx-graph-plugin`     | 无（在 `default` 层里建两个 Group） | `graph:elements`                           | 有哪些元素、位置在哪、谁依赖谁 |
| [Selection](./selection) | `rendx-selection-plugin` | `selection`（z=10，独立变换）       | `selection:selected`、`selection:hovering` | 现在选中了谁、框选到谁         |
| [Drag](./drag)           | `rendx-drag-plugin`      | 无                                  | `drag:dragging`、`drag:targets`            | 正在拖谁、总共移动了多少       |
| [Connect](./connect)     | `rendx-connect-plugin`   | `selection`（复用）                 | `connect:connecting`、`connect:source`     | 从哪个端口开始、吸到了哪个端口 |
| [Grid](./grid)           | `rendx-grid-plugin`      | 自建 canvas（z=-1）                 | 无                                         | 背景点阵画在哪                 |
| [History](./history)     | `rendx-history-plugin`   | 无                                  | 无                                         | 什么时候存快照、能退回哪一步   |
| [Minimap](./minimap)     | `rendx-minimap-plugin`   | 自建 wrapper（z=99998）             | 无                                         | 全图范围与当前视口位置         |
| [Zoom](./zoom)           | `rendx-zoom-plugin`      | 无（改 `scene` 的变换）             | 无                                         | 画布缩放多少、平移多少         |

其中三个插件的实现方式要特别说明，它们不在场景图里：

网格是一张独立的 canvas，插到容器第一个子元素，`z-index` 为 -1，`pointer-events: none`。它按 `spacing` 在容器像素坐标里循环画点，不读 scene 矩阵，因此不跟随缩放和平移；画布移动时，网格保持不动。需要网格跟随视口，得自己重画：在 `zoomPlugin` 的 `onZoomChange` 里调 `grid.draw()`，或改用场景节点。反过来，`selection` 的框选矩形也画在像素坐标里（`selection` 层 `independentTransform`），但它每次缩放后都由 `zoom:change` 触发重算，看起来是跟着内容走的。

缩略图是一个绝对定位的 wrapper，里面一张 canvas，`z-index` 99998（只在事件层之下）。它遍历各层的渲染队列，把节点的世界包围盒缩放到 150×110 的框里，再叠一个视口指示框。它不订阅任何事件，场景变了要手动 `draw()`；只有 `resize()` 会自动重画。

缩放插件直接改 `scene.translate/scale`，不碰层的 `viewMatrix`。改完必须把每个层的 `worldMatrixNeedUpdate` 置为 true 并标脏（`#markLayersDirty()`），因为 `Scene` 改变换只标自己的 `needUpdate`。`independentTransform` 的层（`selection`）会被跳过——选框按屏幕坐标绘制，不跟着缩放变粗。

## 边界

插件之间没有版本协商，也没有依赖注入。软感知全靠探方法：`connect` 对 graph 探 `add` 与 `has`，`drag` 对 graph 探 `get`、对 selection 探 `refreshOverlay`（拖拽时刷新选框），`selection` 不探方法，退让只看通道锁，另读 `drag:dragging` / `connect:connecting` 两个 state 兜底。插件改名、或换掉这几个方法，感知会静默失效。

插件不承诺通用的撤销。`history` 只会在你调用 `push()` 时保存快照，它不知道哪些操作应该进历史。编辑器选择在 `drag:start` 与 `connect:start` 时推一次，是因为这两个事件都发生在改动之前。

插件也不承诺无障碍与键盘操作。缩放插件处理滚轮、空格拖拽与中键，连线插件处理 Escape 取消，其余快捷键由你的应用决定。

想逐页看每个插件的接口与默认值，从 [Graph](./graph) 开始；想先看它们同时在场时怎么接线，读[图编辑器](/graph-editor)。
