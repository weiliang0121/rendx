# 自定义 mark 与 guide

内置八个 mark（`bar` / `arc` / `point` / `line` / `area` / `box` / `violin` / `errorbar`）和三种 guide（轴 / 网格 / 图例）覆盖大多数图。剩下的形状用两个扩展点补，各只有一个入口：

- **mark** 管「一行数据怎么画成一个节点」；
- **guide** 管「标度之外的参考物画在哪」。

线上可以直接看：[Playground → 自定义 mark 与 guide](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=custom)。那一页的源码就是下面这两段代码，本页的每条结论都有对应的单测（`packages/chart-plugin/tests/extend.test.ts`）。

## mark 拥有什么、不拥有什么

先把责任分清，写起来就不会想去找「数据在哪」。

| 归 chart 管                                     | 归 mark 管             |
| ----------------------------------------------- | ---------------------- |
| 数据、行身份 `key`、join 的三态（进 / 更 / 出） | 一个节点长什么样       |
| 标度（域与 range）、坐标系、基线                | 这一行的值怎么变成几何 |
| 节点池、裁剪、进场 / 退场过渡、facet、指针命中  | 缺值的时候隐不隐       |

所以 mark 是无状态的：它不读数据源、不建 join、不算域，每次 `update` 都拿到「这一行已经算好的值 + 标度 + 坐标」。代价是它不能在两次调用之间攒东西；好处是它天然吃到了 join、节点池、裁剪、过渡和 facet——这些都不需要它知道。

```ts
interface MarkDefinition<T> {
  readonly type: string; // children 里的 type 写的就是它
  readonly series?: false;
  readonly traits?: {pickable?: boolean}; // 画出来的东西是否与包围盒相符，默认 true
  create(): Node; // 建节点，按需复用
  update(node: Node, row: MarkRow<T>, ctx: MarkContext): void;
  destroy?(node: Node): void; // 回收时的收尾，通常不用写
}
```

`MarkRow` 是 `{key, datum, index, values}`，其中 `values` 是各通道解析出来的**原始值**（还没过标度）；`MarkContext` 是 `{coord, scales, encoding, baselines}`。两个换算工具已经导出，不必自己重写：

```ts
project(scale, value): number | undefined // 原始值 → 标度空间像素；缺值 / 域外返回 undefined
toScreen(ctx, x, y): Point | undefined    // 标度空间 → 屏幕；任一轴无效就整点作废
```

## 写一个：柱顶的数值标签

一个节点、一行数据、几何全由标度算出。这是自定义 mark 的最小完整形态。

```ts
import {Node} from '@weiliang0121/rendx-engine';
import {project, toScreen} from '@weiliang0121/rendx-chart-plugin';
import type {MarkContext, MarkDefinition, MarkRow} from '@weiliang0121/rendx-chart-plugin';
import type {TextShape} from '@weiliang0121/rendx-engine';

interface Row {
  readonly m: string;
  readonly v: number;
}

function createLabelMark(options: {offset?: number; format?: (value: number) => string} = {}): MarkDefinition<Row> {
  const {offset = 8, format = value => String(value)} = options;

  return {
    type: 'value-label',
    // 文字不参与命中：点在标签上应该命中所属的柱子，而不是这块没有意义的空白
    traits: {pickable: false},
    create: () => Node.create('text', {fontSize: 10, textAnchor: 'middle'}),
    update(node, row: MarkRow<Row>, ctx: MarkContext) {
      const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
      if (!point) {
        // 缺值不画：留在原位会冒充一条真实读数，但节点身份要留着（数据回来仍是它）
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      // 几何交给 `from()`：形状自己标脏（`needUpdate`），重绘与包围盒都由它带起来
      (node.shape as TextShape).from(format(Number(row.values.y)), point[0], point[1] - offset);
    },
  };
}
```

注册有两条路，等价：

```ts
const chart = chartPlugin({
  // …
  marks: [createLabelMark()], // 构造时一起注册
  children: [
    {type: 'bar'},
    {type: 'value-label', clip: false}, // 这一子层不裁到 plot
  ],
});

// 也可以用已有实例加：
chart.register(createLabelMark());
chart.addMark({type: 'value-label', id: 'label', clip: false});
chart.render(); // 加子层要再 render 一次
```

`clip: false` 不是装饰：柱顶那行字本来就贴着 plot 上沿，裁到 plot 里就只剩半行。裁剪是按**子层**决定的，因为「墨迹比数据点大」这件事只在部分子层成立——点是圆的有半径，柱和线是真溢出。

## 四个会被骗过去的地方

这几条都不会报错，页面只是「看起来怪」：

| 你看到的                       | 真正的原因                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 这个子层什么都没画，控制台干净 | `type` 没注册（拼错、或只写了定义没放进 `marks`）。插件取不到定义就跳过这个子层，不打日志                          |
| 数据换了，位置不动             | 直接改 `shape.x = …` 这类字段（绕过了 `from()`）：路径与包围盒都不重建。改字段就得自己置 `shape.needUpdate = true` |
| 缺值停在旧位置                 | 没写 `node.setVisible(false)`：`update` 提前返回，节点保留上一次的几何                                             |
| 想一列一种颜色                 | 一个 mark 只有一种样式。多个样式 = 多个子层，各带一个定义（堆叠柱那页就是这么做的）                                |

## 系列 mark：一个系列一个节点

折线、面积这类形状不可能逐行建节点——一条线的身份是「这条线」，不是「线上的点」。把 `series: true` 打开，`update` 拿到的就是整组已按 x 排好序的行：

```ts
const bandMark: SeriesMarkDefinition<Row> = {
  type: 'range-band',
  series: true,
  create: () => Node.create('path', {}),
  update(node, rows, ctx) {
    // rows 是这一系列的全部行；空数组表示这组没有可画的点
  },
};
```

一个附带后果：系列 mark 的节点不在逐行的节点表里，`chart.nodesOf(id)` 查不到，要用 `chart.seriesNodesOf(id)`。数据过渡也分成两套：逐行 mark 按行 key 插值，系列 mark 按「系列 key → 行 key」逐点插值（见 [架构与接口](./architecture) 的「过渡」一节）。

## guide 拥有什么

guide 是纯函数：**同一份输入永远给出同样的坐标**。它不建节点、不碰场景、不测量文本——只描述「有哪些节点、每个怎么画」，建节点、按 id 复用、分层、淡入淡出都由插件做。

```ts
interface CustomGuideOptions {
  readonly type: 'custom';
  readonly id: string; // 图内唯一
  readonly build: (ctx: GuideContext) => readonly GuideNodeSpec[];
}
```

`ctx` 提供 `coord`、`plot`、`scales`（图级标度）、`scalesFor(child)`（双轴的另一半）、`dpr`。产出的每个节点只描述四件事：

```ts
interface GuideNodeSpec {
  readonly id: string; // 这条 guide 内唯一
  readonly layer: 'grid' | 'labels' | 'guides';
  readonly attrs: Record<string, unknown>;
  readonly geometry: GuideGeometry; // rect / line / text / path
}
```

guide 的三层不是随手分的：`grid` 在 marks **之下**（否则横线压在柱子上），`labels` 放的是一律不裁、可以画到 plot 外面的文字，`guides` 放轴线、图例这类最终覆盖物。

## 写一个：阈值线

一条虚线加右端标注。位置全部来自 `ctx`，没有一处读 DOM 尺寸。

```ts
const TARGET = 24;

const targetGuide = {
  type: 'custom',
  id: 'target',
  build: ctx => {
    const y = project(ctx.scales.y, TARGET);
    if (y === undefined) return []; // 没有 y 标度就什么都不画，而不是画在零上
    const [, py] = ctx.coord.map(0, y);
    return [
      {
        id: 'line',
        layer: 'guides',
        attrs: {stroke: '#888', strokeWidth: 1, strokeDasharray: '5,4'},
        geometry: {kind: 'line', x1: ctx.plot.x, y1: py, x2: ctx.plot.x + ctx.plot.width, y2: py},
      },
      {
        id: 'label',
        layer: 'labels', // 与轴标签同类：画在 plot 之外，不参与 marks 的裁剪
        attrs: {fill: '#888', fontSize: 10, textAnchor: 'start'},
        geometry: {kind: 'text', text: `目标 ${TARGET}h`, x: ctx.plot.x + 2, y: py - 9},
      },
    ];
  },
};

chartPlugin({guides: [{type: 'grid'}, {type: 'axis', axis: 'x'}, targetGuide]});
```

**为什么阈值线不是 mark。** 它不属于任何一行数据，也就没有任何 join 语义：数据增减、窗口平移、facet 切格，它都不该跟着增删。`TARGET` 来自业务，不来自数据——把它塞进数据行里，等于让「目标」变成一条可以被过滤掉、被聚合掉的观测。

**样式为什么不进 `ctx`。** 内置 guide 的样式一律是具名选项（网格的 `stroke`、轴的 `line.color`、图例的 `label.fill`），自定义 guide 照这个惯例把选项闭包进 `build`：`build: ctx => targetNodes(ctx, TARGET, {stroke: C.ink})`。主题切换时示例整页重建一次，闭包里读到的就是新颜色。反过来，如果框架把主题塞进 `ctx`，guide 就从纯函数变成「跟着环境变」，逐值断言也就不成立了。

## 四条规矩

1. **`id` 要稳定、且在本条 guide 内唯一。** 插件按 `id` + 图形类型复用节点，所以 `id` 不能来自数组下标（一条刻度被过滤掉时，后面所有 id 会整体前移，节点就张冠李戴）。同一个 `id` 出现两次会**当场抛错**——两个不同形状共用一个 id 会在每帧互相覆盖，画面上只是闪一下，很难追到这里。
2. **不要在 `build` 里读时间、随机数、DOM 尺寸。** 需要的话在外层算好再闭包进来；否则节点每帧都在变。
3. **要隐藏就返回 `[]`。** 没有 `hidden` 开关：什么时候画、画几个，由 `build` 自己决定。
4. **`facet` 下每格各画一份**，与网格同一规则；只有轴按边分格（`guides: 'edge'`）。所以别在 `build` 里自己算「我在第几格」——`ctx.coord` 与 `ctx.plot` 已经是那一格的。

## 先看内置够不够

扩展点不该是第一选择。这两件事内置就能做：

- **只要一条阈值线、不要标注**：网格本来就能只画指定的几个值。

  ```ts
  {type: 'grid', axis: 'y', tick: {values: [TARGET]}, dash: [5, 4]}
  ```

  代价是它在 `grid` 层（柱子下面），而且没有文字。要压在上面、或要带标注，才用自定义 guide。

- **只要换样式**：`createBarMark({fill})` / `createPointMark({r})` 这类工厂已经覆盖了大部分变体；同名注册会覆盖内置定义（`type` 都是 `'bar'`），所以「把柱子颜色换掉」不需要新 mark。

## 单独测

两个构造函数都导出了，可以不挂 App 直接断言：

```ts
buildCustom({type: 'custom', id: 'target', build}, context, 'target'); // → GuideNodeSpec[]
buildGuides([{type: 'custom', id: 'target', build}], context); // → 与其他 guide 一起求值，id 已带前缀
```

mark 侧没有对应的纯函数——它要的就是那个 `Node`。测试的常见做法是装一个 mock 2D 上下文（`packages/chart-plugin/tests/helpers/canvas.ts`），然后读 `chart.nodesOf(id)` 里节点的 `shape`。
