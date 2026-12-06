# 图表层：架构与接口

> 契约稿，随实现更新。代码在 `packages/chart-plugin`，本文的接口签名与 `src/types.ts` 一一对应。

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
  step?(): number; // 仅类别标度：相邻类别的间距
  ticks?(count?: number): unknown[]; // 连续与时间标度
  nice?(count?: number): Scale; // 返回新标度，不就地修改
}
```

缩放就是换 `domain`：`map` / `invert` 本身不变，场景矩阵始终是单位阵。

`linear` / `log` / `pow` / `time` 的 domain 是区间，`band` / `point` 的 domain 是有序 key 列表——「缩放」对两者语义不同（换区间 vs 换保留哪些 key）。这也是它们不能共用一个标量 zoom level 的原因。

已实现的标度：

| 工厂                     | 域                  | 备注                                                                         |
| ------------------------ | ------------------- | ---------------------------------------------------------------------------- |
| `linearScale`            | 区间                | 退化域落在 range 中点，不贴边、不返回 NaN                                    |
| `logScale`               | 同号且不含 0 的区间 | 映射用自然对数，`base` 只影响刻度与取整                                      |
| `powScale` / `sqrtScale` | 区间                | 保号变换，负值不会变成 NaN                                                   |
| `bandScale`              | 有序 key            | `map` 返回带宽中心；支持 `paddingInner` / `paddingOuter` / `align` / `round` |
| `pointScale`             | 有序 key            | 带宽为 0 的 band，折线的类别轴用                                             |
| `timeScale`              | 日期区间            | 刻度走日历间隔，`ticks` / `invert` 返回 `Date`                               |
| `identityScale`          | —                   | 值即像素，接别的库的布局结果用                                               |

两个非位置通道的接口（返回值不是数字，像素那套语义不成立）：

```ts
interface OrdinalScale<R> {
  readonly domain: readonly Key[];
  readonly range: readonly R[];
  apply(value: unknown): R | undefined; // 未知 key 返回 undefined，不隐式扩域
  invert(value: R): Key | undefined;
}
interface SequentialScale<R> {
  readonly domain: readonly [number, number];
  normalize(value: unknown): number; // → t ∈ [0,1]
  apply(value: unknown): R | undefined; // 交给调用方的插值函数
}
```

刻度和取整复用 `rendx-core` 的 `ticks` / `nice`（与 d3-array 同一套算法），所以浏览器和 Node 里算出同一组刻度，能直接进 golden 断言。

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

两个坐标系，入参空间不同是刻意的：

| 坐标系                                  | 入参                        | 说明                                                         |
| --------------------------------------- | --------------------------- | ------------------------------------------------------------ |
| `cartesian(plot)`                       | `(x, y)` plot 内像素        | y 向下，方向由标度的 range 决定                              |
| `polar({plot, startAngle?, endAngle?})` | `(角度, 半径)`，弧度 + 像素 | 半径范围由半径标度的 range 给，`polarRadiusRange()` 算默认值 |

把角度也改成「归一化 0..1」只会多一层换算，角度的自然单位就是弧度。极坐标的圆心取 plot 中心，`0` 指向正右、`π/2` 指向正上。

矩形网格（facet）没有做成 coord：多格布局要各自持有标度与 plot，属于 chart 的布局层，塞进 coord 会让 `Coord` 不得不持有子坐标系。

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

P1 已落地：标度、坐标系、刻度、格式化与文本尺寸都是独立纯函数，24 + 40 条用例里绝大多数断言来自 d3 生成的黄金数据（`tests/fixtures/d3-scales.json`，仓库不依赖 d3）。

| 已实现                                                                                             | 未实现                    |
| -------------------------------------------------------------------------------------------------- | ------------------------- |
| `ChartPlugin`（三层、join、`setData` / `setScales` / `setCoord`）                                  | 窗口化与节点池            |
| 10 个标度工厂（linear / log / pow / sqrt / band / point / time / ordinal / sequential / identity） | 轴、图例、tooltip、brush  |
| `cartesian` / `polar` + `polarRadiusRange`                                                         | 折线 / 面积 / 散点的 mark |
| `timeInterval` / `timeTicks` / `formatTime` / `formatNumber` / `declareTextSize`                   | enter / exit 过渡动画     |
| `barMark`（柱底固定 `y = 0`）                                                                      | 矩形网格布局（facet）     |

柱子的 baseline 目前写死 0，属于骨架期的简化；真实实现要从 mark 的 `encoding` 里取基线通道。

## 两处刻意与 d3 不同

这两条都有用例钉住，改之前先看清楚：

- **`bandScale.map` 返回带宽中心**，d3 的 `scaleBand` 返回左边缘。要左边缘就 `map(k) - bandwidth() / 2`。
- **`ordinalScale` 遇到未知 key 返回 `undefined`**，d3 会把未知 key 追加进 domain 并循环取色。隐式扩域会让同一份配置在不同调用顺序下画出不同颜色，很难测。

另外时间刻度全部按 **UTC** 计算：同一份数据在 CI 与开发机上必须给出同样的刻度，否则轴没法进快照测试。本地时区显示应该在拿到 `Date` 之后自己做。
