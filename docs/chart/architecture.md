# 图表层：架构与接口

> P0 阶段的契约稿。骨架代码在 `packages/chart-plugin`，本文里的接口签名与 `src/types.ts` 一一对应。

## 它解决什么

引擎负责两件事：把已有的场景画出来，把指针事件送到节点上。图表层负责另一件事：**把一张表变成场景里的节点**。两者之间只有一个契约——场景图。图表层不新增渲染后端，不改事件模型，也不碰 `scene` 的矩阵。

这条边界决定了后面所有取舍：凡是「数据 → 几何」的推导都归图表层，凡是「几何 → 像素」的执行都归引擎。

## 为什么是一个插件，不是一组插件

如果每种 mark 各做一个插件，有三样东西会立刻失去唯一性：

- **domain**。同一张图里柱子和折线共用一根 y 轴，`domain` 必须是所有 mark 的并集。各自持有就会出现两条量程。
- **plot 矩形**。坐标系只有一份，所有 mark 的几何都从它推。
- **图层组**。`marks / labels / guides` 三层要跨 mark 共享，标签层的绘制顺序不能由某个 mark 决定。

这三样一旦跨插件传递，就退化成隐式契约。rendx 已经有前例：`getPlugin('graph')` 那种运行时探测，改个插件名就静默失效。所以落点是：**一个 chart 插件持有数据和坐标，mark 只是注册进它的几何实现**。

## 管线

```text
data ─→ transform（全量，算 domain）─→ channel ─→ scale ─→ coord ─→ mark ─→ 节点
              └── window（索引区间）──────┘
```

两个方向都是纯函数：

```text
出：data ─ key ─ join ─ scale.map ─ coord.map ─ screen ─ 节点属性
入：offset ─ coord.invert ─ scale.invert ─ 二分查 key ─ datum
```

**窗口过滤必须在聚合之后。** `stack` / `dodge` / `bin` 的域要用全量数据算，再按窗口切。反过来的话，平移时堆叠总高会变，柱子上下跳——看起来像 bug，其实是算错了顺序。

## 四个接口

### `Scale`：数据域 → 值域

```ts
interface Scale {
  readonly domain: readonly unknown[];
  readonly range: readonly [number, number];
  map(value: unknown): number;
  invert(pixel: number): unknown;
  bandwidth?(): number; // 仅类别标度
}
```

缩放就是换 `domain`：`map` / `invert` 本身不变，场景矩阵始终是单位阵。

`linear` / `time` 的 domain 是区间，`band` / `point` 的 domain 是有序 key 列表——「缩放」对两者语义不同（换区间 vs 换保留哪些 key）。这也是它们不能共用一个标量 zoom level 的原因。

### `Channel`：字段 → 取值

```ts
interface Channel<T> {
  readonly field: string | ((datum: T, index: number) => unknown);
  readonly scale?: Scale;
}
```

channel 只描述「这一维取哪个字段」，不持有标度、不建节点、不算几何。它引用的标度是 chart 级的那一份。

### `Coord`：值域 → 屏幕

```ts
interface Coord {
  readonly plot: PlotRect;
  map(x: number, y: number): [number, number];
  invert(px: number, py: number): [number, number];
}
```

标度用 `[0, plot.width]` / `[plot.height, 0]` 表达方向，coord 只负责把值平移到 plot 矩形里。这样「翻转 y 轴」是标度的事，「图放在画布哪一块」是 coord 的事。

### `MarkDefinition`：一种几何实现

```ts
interface MarkDefinition<T> {
  readonly type: string;
  create(): Node;
  update(node: Node, row: MarkRow<T>, ctx: MarkContext): void;
  destroy?(node: Node): void;
}
```

只有三个动作：建节点、写属性、销毁。`update` 每次都拿到完整上下文，所以 mark 不持有状态、也不需要知道自己是 enter 还是 update。

## 三层

插件声明三个图层（`Plugin.layers`），`app.use()` 会按 zIndex 排序后逐个 `acquireLayer`：

| 层             | zIndex | pointerEvents | 内容                 |
| -------------- | ------ | ------------- | -------------------- |
| `chart:marks`  | 1      | 开            | 柱子、折线、点       |
| `chart:labels` | 2      | 关            | 刻度文字、数据标签   |
| `chart:guides` | 3      | 关            | 轴线、网格线、图例框 |

三个约束：

- 都低于 selection 的 `zIndex: 10`，选中框永远压在图上。
- 三层都设 `independentTransform = true`，`scene` 的缩放平移对图表无效（同一个 App 里装了 zoom 插件也一样）。
- 只有 marks 层接受指针。`setPointerEvents(false)` 会向下传播给子节点，`Node.hit` 首行就返回。

分层真正的收益不只是 z 序，而是**脏标记隔离**：每层的 `sign()` 独立，改标签颜色时 marks 层不重绘。

## 五条已定的约定

**1. 不测量。** 标签宽度由声明推出，旋转角度、tick 数、间隔全部显式传参。重叠不处理，且作为设计结果固定进 golden 图——否则半年后一定有人把测量加回来。

**2. 标签数量是推导量。** `tick 数 = clamp(floor(extent / minGap), 2, maxTicks)`，再加 `maxLabels` 硬上限。节点数是 `O(ticks)`、与数据行数无关：10 万行和 10 行画的是同样多个标签。

**3. 缩放换 domain，不动矩阵。** 图表层的一切几何都由 `scale.map` 推出来，`layer.worldMatrix` 保持单位阵。验收里有一条就是断言它不变。

**4. 不实现 `serialize` / `deserialize`。** 图表的节点是数据的投影，快照应当存输入而不是投影。这两个方法在 `Plugin` 上是可选的，`app.toJSON()` 只收集实现了的插件——所以「不进快照」不需要改引擎。

**5. 命中读 `offsetX` / `offsetY`。** 事件对象同时带 `offsetX`（renderer 本地像素）和 `worldX`（再过一遍 scene 的逆矩阵）。两者在矩阵为单位时相等，一旦 scene 被缩放就会不等，图表侧只读前者。

## 现在的状态

P0 骨架已经能跑通，`packages/chart-plugin/tests/chart-plugin.test.ts` 覆盖了七件事：图层注册与解耦、三行数据出三个 rect、`scene.pick` 命中、按 key 复用节点、exit 清理、换 domain 不动矩阵、不进快照。

| 已实现                                                            | 未实现                    |
| ----------------------------------------------------------------- | ------------------------- |
| `ChartPlugin`（三层、join、`setData` / `setScales` / `setCoord`） | 窗口化与节点池            |
| `linearScale` / `bandScale`                                       | 轴、图例、tooltip、brush  |
| `cartesian`                                                       | 折线 / 面积 / 散点的 mark |
| `barMark`（柱底固定 `y = 0`）                                     | enter / exit 过渡动画     |

柱子的 baseline 目前写死 0，属于骨架期的简化；真实实现要从 mark 的 `encoding` 里取基线通道。
