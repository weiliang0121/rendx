# 图表层：架构与接口

> 契约稿，随实现更新。代码在 `packages/chart-plugin`，本文的接口签名与 `src/types.ts` 一一对应。

## 它解决什么

引擎负责两件事：把已有的场景画出来，把指针事件送到节点上。图表层负责另一件事：**把一张表变成场景里的节点**。两者之间只有一个契约——场景图。图表层不新增渲染后端，不改事件模型，也不碰 `scene` 的矩阵。

这条边界决定了后面所有取舍：凡是「数据 → 几何」的推导都归图表层，凡是「几何 → 像素」的执行都归引擎。

## 为什么是一个插件，不是一组插件

如果每种 mark 各做一个插件，有三样东西会立刻失去唯一性：

- **domain**。同一张图里柱子和折线共用一根 y 轴，`domain` 必须是所有 mark 的并集。各自持有就会出现两条量程。
- **plot 矩形**。坐标系只有一份，所有 mark 的几何都从它推。
- **图层组**。`grid / marks / labels / guides / overlay` 五层要跨 mark 共享，标签层的绘制顺序不能由某个 mark 决定。

这三样一旦跨插件传递，就退化成隐式契约。rendx 已经有前例：`getPlugin('graph')` 那种运行时探测，改个插件名就静默失效。所以落点是：**一个 chart 插件持有数据和坐标，mark 只是注册进它的几何实现**。

## 管线

每帧三遍，顺序不能换：

```text
① 域    data（全量）─→ channel.domain ─→ 合并 ─→ 标度工厂 ─→ Scale
② 窗口  x 的 domain ─→ 排序索引 + 二分 ─→ [start, end) ─→ 要画的 key
③ 值    key ─→ channel 取值 ─→ scale.map ─→ coord.map ─→ mark ─→ 节点属性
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

### `ChannelSpec`：字段 → 取值 → 域

```ts
interface ChannelSpec<T> {
  readonly field: string | ((datum: T, index: number) => unknown);
  readonly type?: 'continuous' | 'ordinal';
  readonly scale?: Scale | ScaleFactory; // 实例 = 固定域，工厂 = 域随数据走
}

type ChannelDomain = {type: 'continuous'; min: number; max: number; count: number} | {type: 'ordinal'; keys: readonly Key[]};
```

channel 只描述「这一维取哪个字段」，不持有标度、不建节点、不算几何。它做三件事：取值、推域、在值的环节交出 `values`。

**`scale` 的两种形态决定域的归属**，这件事不靠猜，用类型区分：

- 传**工厂** → 域从数据聚合（例：y 的上下界）；
- 传**实例** → 域由调用方定死（例：窗口化后的 x，缩放就是重建一个 domain 不同的实例）。

域形态的判断优先级是：显式 `type` → 已有标度的能力（有 `bandwidth` 是类别、有 `ticks` 是连续）→ 数据里是否全是有限数字。最后一条只是默认值：**用数字当类别（年份、编码）必须显式写 `type: 'ordinal'`**——`'2000'` 这种字符串也会被当成数字，于是 `domainKeys()` 拿到空数组、标度没有位置，整条折线一个节点都画不出来，而且不报错。

列里只要有一个非数值就被判成类别列，推断不做事后稀释——若把脏值当缺值跳过，图表会静默地少一根柱；判成类别你至少能看见轴上多了一个怪刻度。`'N/A'` 这类占位符要按数值画，就显式写 `type: 'continuous'`。

域按「数据版本 + 字段」缓存：平移只换 x 的 domain，y 的聚合不该跟着重跑（那是 O(n) 一遍）。

mark 不再自己读字段——`MarkRow.values` 已经是各通道解析好的原始值，换字段名只需要改编码。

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

矩形网格（facet）没有做成 coord：多格要各自持有 plot、标度与节点表，属于 chart 的布局层，
塞进 coord 会让 `Coord` 不得不持有子坐标系——它实现在插件的 `facet` 选项里（见「矩形网格」一节）。

### `MarkDefinition`：一种几何实现

```ts
interface MarkDefinition<T> {
  readonly type: string;
  readonly traits?: {pickable?: boolean};
  create(): Node;
  update(node: Node, row: MarkRow<T>, ctx: MarkContext): void;
  destroy?(node: Node): void;
}
```

只有三个动作：建节点、写属性、销毁。`update` 每次都拿到完整上下文，所以 mark 不持有状态、也不需要知道自己是 enter 还是 update。

柱、点这类 mark 一行一个节点；折线和面积不行——一条线的身份是「这条线」，不是线上的点。所以还有第二种：

```ts
interface SeriesMarkDefinition<T> {
  readonly type: string;
  readonly series: true;
  create(): Node;
  update(node: Node, rows: readonly MarkRow<T>[], ctx: MarkContext): void;
}
```

插件把可见行按 `series` 通道（默认名就叫 `series`，可在构造选项里改）分组，组内按 x 升序，一个组一个节点。没有这个通道时整张图算一个系列。

**`traits.pickable`** 只声明一件事：画出来的东西是否与包围盒相符。矩形与圆点相符；细线的包围盒铺满整个 plot，若参与命中，鼠标落在空白处也会选中它。所以 `line` / `area` 默认 `pickable: false`，创建节点时直接 `setPointerEvents(false)`。

**基线来自通道，不是写死的 0。** `ChannelSpec.baseline` 同时管两件事：域必须包含它（柱状图从 0 起，否则 0 落在域外），以及柱底/面积底画在哪。逐行覆盖走 `<通道>0`（例如堆叠图声明一个 `y0` 通道），`baselineOf` 的优先级是「行上的 `y0` → 通道的 `baseline` → 0」。

## join：三种之外还要两种

d3 的 data join 是三态（enter / update / exit）。图表有了窗口之后，`exit` 必须拆成两种，否则平移一圈就是「全删再全建」：

| 态          | 含义                     | 节点                                    |
| ----------- | ------------------------ | --------------------------------------- |
| `enter`     | 从没建过                 | `create()`                              |
| `reenter`   | 池里有，直接复用         | 只改属性，不 create                     |
| `update`    | 已在层上                 | 只改属性                                |
| `park`      | 出窗但数据还在           | 从层上摘下，留在池里                    |
| `remove`    | 数据没了 / 池满被淘汰    | 销毁                                    |
| `duplicate` | 重复 key，只保留首次出现 | 忽略（两个节点抢一个 key 必有一个泄漏） |

这不是优化而是必须：基准里建一个节点 8.5µs、重算一行几何 441ns，差约 20 倍。

身份只来自显式 `key()`：不往用户数据上写 `__id__`（污染调用方数据，冻结对象直接抛错；内容相同的新对象还会被判成新行），也不拿节点名字当标识（名字是展示用的，改标题不该换节点）。

池容量 `performance.maxParked` 默认不限，数字等实现完之后按场景标定。

## 窗口：由 domain 反推

窗口是数据数组上的半开区间 `[start, end)`，来源分两种：

- **类别标度**：`band` / `point` 的 `domain` 本身就是「这一屏有哪几类」，缩放换的是它保留哪些 key；
- **连续标度**：`domain` 是值区间，把数据按 x 通道值排序后二分得到区间。

`indexByValue` 在输入已升序时只做一次线性扫描（不排序、不分配下标表），乱序才排序。值不是有限数的行不进索引——没有数值就无法定位。

`overscan` / `pad` 会把窗口外的行也建出来。它们画在 plot 之外，plot 裁剪会把这部分切掉——但节点、`join`、几何计算的成本已经先付了，所以默认 0：要多带几行（例如为了折线在边界上不断开）才开。

## mark 组合：一张图叠多个 mark

柱 + 线、柱 + 点这类叠加不是第二套代码路径：`children` 不传时就是“只有一个子层”，
`markType: 'bar'` 等价于 `children: [{type: 'bar'}]`。

```ts
chartPlugin({
  data, key, coord,
  channels: {x: {...}, y: {field: 'v', baseline: 0, scale: ...}},   // 图级默认
  children: [
    {type: 'bar', id: 'bar'},
    {type: 'line', id: 'rate', channels: {y: {field: 'rate', scale: ...}}},  // 覆盖 y → 右轴
  ],
});
```

**哪些共享、哪些按子层分。** 数据、`key`、`coord`、窗口、行顺序、三个图层属于整张图；
通道表、标度、join、节点表与池按子层分。分界不是风格问题：共用一个 `Map<Key, Node>` 时，
后画的子层会认为前一个的节点是自己要复用的，于是拿错对象形状；共用一个 join 则两侧互相挤掉 key。

**子层覆盖的作用域是“自己声明过的通道”**。`encoding` / `channels` / `scales` 里出现过的通道
按子层重算域与标度，其余通道直接复用图级那个**实例**（不是“值相同的新对象”）。x 轴若
每个子层各建一份，将来画轴、命中反查就会拿错那一份。

**节点名带子层前缀**（`mark-bar-1月` / `series-rate-__all__`）：同层里两个子层的 key 会重复，
不带前缀就相互覆盖。公开 API 也不带 id 时取第一个子层（`nodes` / `keys` / `lastJoin`），
多 mark 图里要用 `nodesOf(id)` / `scalesOf(id)` / `lastJoinOf(id)`。

**绘制顺序 = 声明顺序**，后声明的压在上面（同层 children 顺序即 z 序）。

这条在运行中也成立，不只首帧：节点默认是追加到层末尾的，所以数据长出来一行时，
那根新柱会被追加到所有线节点之后——于是一条本来该盖在柱子上的线，被半路冒出来的一根柱盖住了。
现在每个子层记住自己排第几，新节点（含从池子里回来的）都插回自己那一段的末尾，
`Graphics.add(child, index)` 就是为这件事加的。代价与「上层子层已有多少节点」成正比，
和节点总数无关：典型的柱 + 线只有一个节点要跳过。

`index` 越界按追加处理，不抛错——算错位置时画错的顺序比抛错更难查，所以越界是明确的“放到最上层”。

**一个旧的坑被这条改动钉死**：单 mark 时代 `renderRows()` 开头会 `clearSeries()`、
`renderSeries()` 开头会 `clearRows()`，叠两个 mark 时后画的会把前一个的节点清空。现在清理
只发生在“同一个子层内从一种形态切到另一种”，并有回归用例守着。

## 尺寸编码：range 是像素，映射由调用方给

`size` 是位置之外的第三个编码通道，落点只在 mark 里：

```js
channels: {size: {field: 'pop', scale: d => sqrtScale({domain: [0, domainRange(d)[1]], range: [3, 16]})}}
```

`range` 就是半径像素——和轴带的 `size`、图例格子的 `itemWidth` 一样，是调用方给的常量。
框架不做的两件事：不去看这一批点整体有多大再定范围（那要量，还不稳定），
也不会因为某个值缺了就换一套映射。

三条口径：

- **面积正比于数值要用 `sqrtScale`**。半径线性映射会把面积按平方放大，眼睛读到的量级就被夸大了一倍。
- **缺值退回恒定半径，不隐藏这个点**。隐藏会让“少了一个点”和“值为空”分不清，而半径是次要编码，
  退回默认值仍然读得出 x / y。
- 通道值只认有限数值。`Number(null)` 是 0，照那样算会把缺值画成最小的一颗点。

## 矩形网格（facet）：格是布局，不是坐标系

`facet` 把一个字段的每个取值切成一块 plot。`columns`、`gap`、`titleHeight` 全是调用方给的常量，
行数是 `ceil(面板数 / columns)`，每格宽高由外层 plot 均分——没有一项来自「画布够放几格」这种量文本的判断。

```js
facet: {field: '地区', columns: 3, gap: {x: 14, y: 18}, titleHeight: 16, scales: 'shared', guides: 'edge'}
```

**运行态的单位是「子层 × 面板」。** `children` 是声明，运行态是每声明每格一份 cell（join、节点表、
值缓存、上次标度都随 cell）。两个直接后果：

- 同一个 key 在每格各有一个节点，**key 必须把分组字段带上**（`${row.q}/${row.m}`），否则两格抢同一个 key；
- 节点名带面板后缀（`bar@华东`），插入位置仍按声明顺序算，所以格数变了也不会打乱「柱在下、线在上」。

**共享的是域，不是标度实例。** `scales: 'shared'`（默认）下每格的域一样，但位置标度的 range 不一样——
格宽不同。所以 `ScaleFactory` 的第二个参数是**这一格的 plot**：

```js
x: {field: 'm', scale: (domain, plot) => bandScale({domain: domainKeys(domain), range: [0, plot.width]})}
```

写死 `[0, 100]` 也能跑，但格宽不是 100 时柱子会溢到格间距里被裁掉——这是「range 是给定像素」在
facet 下的直接后果。`scales: 'free'` 才是每格按自己那段数据算域，那时格与格**不能比大小**。

**guide 按格求值**：节点 id 加面板前缀（`华东/axis-y:line`），面板标题也走同一套（`华东/facet:title`）。
`guides: 'each'`（默认）每格一套完整的轴；`'edge'` 只画外圈——x 轴在最后一行，y 轴在第一列、
`side: 'right'` 的在最后一列，网格仍然每格都画。图例是整张图一份，**不带面板前缀**，
否则某格消失时它会被当成新节点重建。

**格数变化是布局变化，同样要插值。** 面板数或列数一变，格 rect 就变；这一条单独记在
`LayoutTransition` 上（`fromPlots` / `toPlots`），与标度用同一段时长、同一个进度：

- 每帧 `lerpPlot` 出这一格的 plot，marks 的补间与 guide 的求值都用它；
- 裁剪路径是**所有格拼成的多矩形**：一条 path、多个子路径、仍然只有一个 `ClipPath` 对象，每帧重建即可，
  节点不用按格换引用；
- 判据是 plot 指纹，不是数据长度：格数没变、只是值变大顶开域时，动的是标度那一段。

**标题带高度是给定量，不是估值。** `titleHeight` 只做一件事：从每格顶部切出这一段（`plot.y += titleHeight`、
`plot.height -= titleHeight`），写 `0` 就不画标题。标题文本贴在 `plot.y - 6` 处、水平居中——宽度不量，
所以标题比格子长会压到邻格。处理方式和「plot 给窄了柱子放不下」是同一件事：调 `titleHeight`、改短文案，
或者在 `facet.title` 里自己截断。这与 `columns` / `gap`、轴带的 `size`、图例的 `itemWidth × itemHeight`
是同一条输入约定——**所有尺寸都由调用方给定**，没有一处是「先量文本再排版」算出来的。

**缺值行不进任何一格**，也不给它一个空面板：那等于把「没填」画成一种分类。

## 极坐标：饼图是堆叠段，雷达是闭合折线

`polar` 的入参是 **(角度, 半径)**：角度用弧度、半径用像素。所以换坐标不需要新的通道约定——
`x` 通道就是角度、`y` 通道就是半径，桩状图那套「类别 → 角度、值 → 半径」直接成立。

**饼图不是第二种几何，是极坐标里的堆叠段。** 一行一个扇区，角度区间来自行上的 `x0 → x`，
与桩状图的「基线 → 值」是同一个口径（`baselineOf` 先看行上的 `x0`）。累计和由调用方算：
框架不替谁求和，也不去数共有几个类别——`x0` 只是数据里的一个通道，声明它就行。

```js
channels: {
  x0: {field: 'start'}, // 累计起点：只取值，不要标度
  x: {field: 'end', scale: linearScale({domain: [0, 1], range: [START, START - TAU]})},
  y: {field: () => 1, scale: linearScale({domain: [0, 1], range: polarRadiusRange({plot, innerRadius})})},
}
```

半径是**给定的像素区间**：缺省的 `radius: 'range'` 取 `y` 标度 range 的两端，饼与环只差内半径；
`radius: 'value'` 才把半径交给值映射（玫瑰图）。缝隙 `padAngle` 用弧度不用像素——
同一圈上内窄外宽，用像素给会让每一片各缺一块；缝隙比扇区还宽时那一片不画（反向的小扇形比空着更误导）。

一条闭合 path 画完一个扇区：外弧 → 内弧反向 → 闭合，环孔靠反向绕行（非零环绕）留出来。
整圆（只剩一片）不能用一条 `A` 命令，起点终点重合会被当成零弧，所以拆成两个半圆。

**圆角（`cornerRadius`）是像素，切点是解出来的。** 一个角由「弧 + 径向直线」夹成，圆角圆要同时与
两者相切，于是弧上让开 `asin(r / (R − r))`、直线上的切点退到 `(R − r)·cos(同一角度)` 处；按弧长
近似会让圆角在一侧「咬」进扇区一点。三个角共用一个半径，径向上两个切点之间那段直线必须留着——
整条边都圆掉就不再是同一个扇区。半径是给定量，放不下时按几何上限往下收（每次 ×0.75，收到 0 就退回
直角）；超过半圈的那一片，圆心那个角的内角大于 180° 是反向的，不切——切了会鼓到邻片上去。整圆没有角。

**雷达就是「极坐标里的一圈闭合折线」**：角度轴仍是类别轴（`bandScale` 的 range 铺满一圈），
半径轴是值轴，折线加一个 `closed` 就是多边形。闭合是折线的选项，不是新的 mark——
少于三个点时它不闭合（两个点加一条回边只是在同一条线上描一遍）。

**命中：极坐标要分两件事。**

- 角度是**区段**不是点：行上带 `<通道>0` 时 `logicalHit` 按区间包含判定。一个跨 120° 的扇区，
  中间离两端都远，「最近端点」会把指针判给隔壁——这是这一批里真正会读错数的地方。
- 半径要过一遍 range：`Coord.kind === 'polar'` 时，非驱动轴的那个数是半径，落在
  `y` 标度 range 之外就不命中。饼图的环孔、圆形以外的四角在纸上没有墨，所以点不到。

两条边界（都写了用例钉住，避免以后被当成 bug））：`padAngle` 是 mark 的渲染细节，命中那层不知道它存在，
缝隙仍归被切出来的那一片；**极坐标的 guide（极轴、极网格）还没做**，示例里的三圈环与五根轴
是画布上的普通节点，不假装是框架画的。

## 过渡：进出淡 opacity，数据变化插值

`transition` 是图级选项，两个方向各自给时长与缓动，`stagger` 决定同一批里错开多少毫秒：

```js
transition: {
  enter: {duration: 420, easing: 'outCubic', from: 0},
  exit: {duration: 240, easing: 'inCubic', to: 0},
  stagger: 55,
}
```

`enter` / `exit` 只动 `opacity`，这是有意的边界：内置 mark 都不写这个属性（`bar` 只改几何与 `visible`），
所以进出过渡不会和几何打架。它也只是节点上的一个属性，所以 canvas 与 svg 走同一条路径。

**数据变化走另一条路：插值的是值，不是几何。** `update: {duration, easing}` 打开后，
同一个 key 再次渲染时，插件记住上一次真正画出去的那份通道值，把 `from → to` 写进一条过渡记录；
每帧插出当前值、再调一次 mark 的 `update`（`row.values` 换成插值结果）。

这么做的直接后果有三条：

- **所有 mark 自动获得它**，不需要声明「哪些属性可插值」。柱子的高度、点的位置、气泡的半径，
  都是拿插值后的值重新算出来的——中间帧画的是真实的中间值，不是两段几何按权重拼起来。
- **只有两边都是有限数值、且确实变了的通道才插**。月份这种类别字段没有中间态，
  它在这一帧直接就是新值；同一行里数值在动、类别已经到位，是正常画面。
- **系列 mark 按行插，不按路径插**。`line` / `area` 一个系列一个节点、路径是 `d` 字符串，
  但节点里装的是一整组行：同一份 `values` 记录改成「行 key → 值」，同一个 key 的点从旧值走到新值，
  每帧重算整条路径。中间帧是**真实中间值连成的线**，不是两条 `d` 字符串的加权平均。
  新出现的点没有上一次值，直接画目标值（借邻居的值等于画一个这行从来没出现过的数）；
  走了的点当场离开路径——行集合本身不插，长度不保留中间态。

系列那三条口径值得单独说，因为它们是「插值」这件事在「一个节点装一整组行」时的必然结果：

- **身份是行 key，不是位置**。同一个月份才对应同一个点；`key` 缺省是数组下标，
  这时在开头插一行会整条线按位置错位着插过去——那是下标身份的自然后果。
- **行集合不插**。这一帧画的就是新集合：新点直接落在目标值上，走了的点当场离开路径。
  中间态只存在于「每个点的值」里，不存在于「这条线上有几个点」里。
- **和 reflow 是同一条时间线**。每帧喂给 mark 的既可以是插值后的值，也可以是混合标度，
  两者可以同时发生（换域 + 换值）；`line` / `area` 因此不需要另写一套动画。

**退场不是立刻删除，而是「淡完再收场」**。`park`（出窗）与 `remove`（数据删除）都等淡出画完
才真正摘节点，区别在收场时怎么处理 `#rank`：

- `park` 把节点从层上摘下来、**保留 rank**，下次从池里回来时插入位置还认得它；
- `remove` 连 rank 一起删，并按当初建它的定义销毁。

这条不能省：`#insertPoint` 从层末尾往前走，遇到 rank 表里没有的节点会当它「来路不明」直接停下。
淡出节点要是提前丢了 rank，新节点就会被追加到层末尾、压到上层子层（线）上面。

**淡出没画完就同 key 回来，会复活原节点**：从当前不透明度接着淡回 1，而不是先跳回 0。
节点身份不变是关键——换一个新节点，命中反查、对外引用和池里的旧节点都会错位。
为此子层额外记一份「正在淡出的 key → 节点」，`remove` 侧被抢回来时还要放回节点表。

**逐帧推进交给引擎**：`App.onFrame(fn)` 在 `scene.tick` 之后、绘制之前调用，返回 `true` 表示
还有事没做完，rAF 链就继续——即使这一帧没有任何层变脏（比如还卡在 stagger 的延迟里）。
配合 `App.advance(time)`，测试可以用给定时间戳把动画推到任意确定的位置，不需要 mock rAF、
也不依赖真实耗时；未挂载的 App（测试、静态导出）不会自己动，由调用方 `advance` 驱动。
同一帧里淡完的节点一次性摘（`#detach` 超过 32 个走 `removeChildren`），避开逐个 `remove` 的 O(n²)。

playground 的 transition 示例走五幕：12 根进场 → 换一组值 → 8 根退场 → 8 根进场 → 值换回来。
为此**两个标度都传实例**（x 固定 12 个槽位、y 固定 0–100）：域要是跟着数据走，
多出 8 根的那一刻其余 4 根会一起变宽变矮，值一变又会整体重排，两种变化叠在一帧里，
就看不出哪几根是「正在进场」、哪几根是「值在走」——过渡本身没错，是域没给定。

**值在动、位置也可能跟着动，这两件事由两个选项分别决定**：`update` 决定值插不插，
`reflow` 决定映射插不插。默认两个都开，所以起步帧等于上一帧画面、收尾等于「新数据直接渲染」；
把 `reflow` 写成 `'freeze'` 就退回老行为——值在插，标度已经跳到新的，起步帧不再等于上一帧画面。

### 数据集长度变化：默认「跟随」，轴与网格一起动

| 变化                 | 谁处理                    | 有过渡吗                                           |
| -------------------- | ------------------------- | -------------------------------------------------- |
| 多了几行             | `enter`                   | 有，逐根淡入（`stagger` 错开）                     |
| 少了几行、且标度没变 | `exit`                    | 有，淡完才摘（不配 `exit` 就是立刻删）             |
| 长度变了、域也跟着变 | `reflow`（默认 `follow`） | 有：柱子一边变宽变窄一边滑到新槽位，轴与网格同步走 |

两个选项各管一个方向，可以任意组合：

- `reflow: 'follow'`（**默认**）：几何从**旧标度**插到**新标度**，时长取 `update.duration`。
  插的是映射（`map` / `bandwidth`）不是几何：每帧仍走 mark 的 `update`，所以柱宽、基线、堆叠、
  缺值判定一起走，换 bar / box 也不用改代码。`t = 0` 直接返回旧标度、`t = 1` 直接返回新标度，
  两端都不是近似——起步帧等于上一帧画面，收尾与「新数据直接渲染」逐值相等。
  系列 mark 也一样：路径本来就是标度现算的，喂混合标度就是逐帧重算，所以折线在换域时跟着滑动，
  实测首帧仍落在旧布局上（新键在旧标度里没有位置，那一帧画不出来，随后从轴外滑进来）。
- `reflow: 'freeze'`：显式关掉。长度一变几何当场重排，离场的柱子留在旧位置淡出——
  那根旧柱会横跨在两根新柱之间。
- `exitOnReflow: 'remove'`：重排那一帧要走的节点直接摘掉，不淡出。它只管重排那一帧，
  标度没变时仍按 `exit` 淡出；与 `reflow` 正交，`follow + remove` 也能组合。

判断「要不要重排」看的是**标度指纹**（域 / 区间 / 带宽），不是数据长度：值变大把域顶开同样算重排，
而只改颜色、只改顺序不算。指纹不逐字段比——类别标度的 `domain` 是 key 列表，比长度会漏掉
「换成另一组同长的 key」。

#### guide 为什么不用另写一套动画

轴、网格、图例都是「标度 + plot」的纯函数（见上一节），所以只要**喂给它们的是插值中的那份标度**，
它们就自动跟着走：marks 与 guides 读同一份记录（图级 `#graphLayout`、子层 `layout`），
进度用同一个缓动值。每帧重算 guide 的代价只是那几个节点的一次属性写入——节点仍按 id 复用。

这条同时决定了「刻度什么时候出现」：`guideTicks` 会丢掉落在轴长之外的刻度（它在轴带外面悬着，
轴线上根本没有这一段），而下标仍按**完整刻度表**算。于是新域多出来的刻度是从轴外滑进来的，
跨进轴长的那一帧才第一次产出节点、跟着 `enter` 淡入；越界也不会让别的刻度改名，节点不会张冠李戴。

guide 节点自己也走同一份 `enter` / `exit` 时长（没有 `stagger`）：多出来的刻度线、图例条目
和对应的柱子一起淡进来；淡出中的节点遇到同一个 id 回来会复用原节点、从当前不透明度接着淡，
和 mark 的「复活」是同一条规则。一个绕不开的实现细节：`#applyGuide` 是整份替换属性，
所以重排期间每帧要把当前 opacity 写回去一次，否则会被抹掉。

代价与边界，用之前要知道：

1. 系列 mark 的点身份来自行 key：`key` 缺省是**数组下标**，这时在开头插一行会让每个下标「换人」，
   整条线按位置逐点插过去——那是下标身份的自然后果，不是过渡算错；要稳定就传 `key`。
2. `follow` 依赖 `update.duration`：没配时长它就什么也不做（退回瞬移）。
3. 位置是按映射插的：band 的 `map` 与 `bandwidth` 线性插值，所以从 4 槽位到 8 槽位，
   柱子是一边变窄一边滑到新位置——不是先缩后移。
4. 图例不受标度影响（格子是给定的常量），所以它只在条目增减时淡入淡出，不做位置插值。
5. 想彻底不重排，仍然只有一条路：**域自己给定**（标度传实例），长度变化就退回成「行增删」。

playground 的 reflow 示例只演示最终方案：4 根 ⇄ 8 根来回，域跟着数据变，所以每一幕都已经是最难的那一档
（带宽与 y 上界同时变、还有柱子进出）。另外两个开关保留在 API 里、页面上不演示：想对比就把
`reflow` 写成 `'freeze'`，或把 `exitOnReflow` 写成 `'remove'`，改一行即可。

这一页同时是「三种做法」那次取舍的结论：并排对比是选型手段，选完就该只剩一种——不然每个新读者
都要先花时间搞清「哪一块是推荐值」。

## 交互：逻辑命中是唯一一种命中

tooltip 与刷选共用一件事：**从像素反推数据**，而不是问“指针压在哪块墨上”。

节点命中在这里不好用：折线与面积是 `pickable: false`（细线的包围盒铺满 plot、面积则把整块 plot 算成自己），
而柱状图想要的手感恰好相反——整列都能点，包括柱与柱之间的空白。所以命中换个出发点：

```text
pointer(px, py) → coord.invert → plot 局部像素 → 标度 invert → 这一列是哪一行
```

三条口径定下来：“点得中”与“画得出”是两件事：

- **类别轴**（band / point）：`invert` 按“离哪个类别中心最近”归属，整列都算命中。容差就是带宽——
  不需要另一个参数。步骤再小也不影响命中：`invert` 是除法，不是几何判定，所以 0.06 设备像素的间距依然能点中（
  这正是像素可表达性那张表里 `expressible` 与 `visible` 要分开报的原因）。
- **连续轴**：逐行比像素距离取最近；要“点空了就没提示”就写 `radius`，一个给定的像素常量，
  不是拿图形尺寸算的。不写就不设上限（折线常用）。
- **窗口外的行不参与**：候选集是 `#visibleOf(cell, visibleKeys)`，与画出来的那批逐行一致。
  于是“看不見的行点不到”，不需要另写一条过滤。

命中结果带着三样东西：`key` 与完整 `datum`；`values`（**每个子层**里这一行的通道值，柱 + 线的组合图
因此一次拿到两列数）；`snap`（命中行在屏幕上的位置，驱动轴吸附、另一轴取指针）。

### 命中要花多少：一次实测与那一处缓存

`pnpm bench` 的「逻辑命中」一组（`bench/chart.bench.ts`，Node 22 + happy-dom + vitest bench，本机实测）：

| 路径                                        | 规模     | 每次     |
| ------------------------------------------- | -------- | -------- |
| `logicalHit`，类别轴（`invert` + 按类取行） | 10k 行   | 0.21 ms  |
| `logicalHit`，连续轴（逐行比像素距离）      | 10k 行   | 0.30 ms  |
| `chart.hitTest`：建行表 + values + 吸附     | 1k 行    | 0.018 ms |
| `chart.hitTest`                             | 10k 行   | 0.17 ms  |
| `chart.hitTest`，facet 6 格 × 1k            | 6k 行    | 0.19 ms  |
| 对照：`scene.pick`（节点命中）              | 10k 节点 | ≈2 ms    |

第一版量出来是 **1.11 ms**（10k 行、1k 行是 0.10 ms）：比纯函数那 0.21 ms 多出的 0.9 ms 全花在**重建行表**上——
每次 pointermove 为每一行新建一个 row 对象、再新建一个 values 对象。而这张表只随**数据与通道**变，
与指针位置、标度、布局都无关。所以按 cell 缓存（`MarkCell.hitRows`，按 `dataVersion` / `configVersion` 失效），
命中时按当前可见 key 取用；有窗口或 facet 时按可见那批挑，代价随**可见**行数走。之后 10k 行降到 0.17 ms。

两个数字放在一起才说明问题：逻辑命中在 10k 行上比节点命中（`scene.pick` 两次运行 1.7–2.1 ms）便宜一个数量级——
前者是几次除法加一趟扫描，后者要把场景树走一遍。但这不是“节点命中慢”，而是两者回答的问题不同。

缓存也有它该有的边界：`setData` / `setChannels` 会打掉它（各有一条用例钉住），命中行与 `datum` 是同一份对象，
不要就地改它。指针事件最多 60–120 Hz，0.17 ms 占一帧的 1%；但**重排进行中** `render()` 每帧会按上次指针重算提示，
那 0.17 ms 是叠在每帧上的开销——这正是缓存要留在插件里的原因，它把「每帧重建 10k 个对象」变成了「复用一张表」。

### tooltip：尺寸给定量，准线吸在命中的那一行

```js
tooltip: {
  width: 104, lineHeight: 16, padding: 8, offset: [14, 14], fontSize: 11,
  format: hit => [`${hit.key}`, `销售额 ${...}`, `占比 ${...}`],
  crosshair: {stroke: '#98a2b3'},
  hit: {radius: 16},   // 可选：碰哪一行（轴、距离上限、用哪个子层）
}
```

宽度 / 行高 / 内边距 / 偏移全是像素常量，文本一行也不量：文本比盒子长就溢出，
与坐标轴标签、facet 标题同一条口径。文本基线按“行顶 + 字号”算，**不用 `dominant-baseline`**：
canvas 有这张映射表，SVG 没有，同一份代码在两种后端上就会错半个行高。
盒子默认摆在指针右下方，右边或下边放不下就翻边，最后再钳进 plot，所以贴着画布边悬停也不会跑到轴带上去。

准线画在 **`snap`** 上而不是指针位置：它回答“吸附到了哪一列”。这一条比看起来重要——整列都算命中，
不给视觉反馈的话，用户无法知道自己其实还没到下一列。

内容默认由 `defaultTooltipLines` 生成（标题是驱动轴上的值，之后一行一个子层，用子层 id 当标签），
要写中文名就自己传 `format`：框架不猜字段含义。

### 刷选：选中的是行，不是图形

```js
brush: {axes: 'x', threshold: 4, fill: '...', onSelect: selection => ...}
```

松手时按“每行的位置是否落在框里”筛，所以：折线（只有一个节点）能选出一串点，被上层盖住的行也算得进来，
缺值的行永远选不中（它本来就没画）。结果里 `keys` 是主输出；`x` / `y` 是附带的反解区间，
**类别轴上恒为 `null`**——两个 key 之间没有“区间”。

三条边界：

- 拖得比 `threshold` 还短当点击，不算刷选，上一次的选择保持不动（否则拖动画布会一直清空选区）。
- 刷选占用 `pointer-exclusive` 通道（优先级 25，drag 是 10）：同一个 App 里装了拖拽插件，也不会两边一起动。
  拿不到锁就不画，不会悄悄改成拖拽。
- 拖拽过程中不调 `onSelect`，只在松手时调一次；框留在画布上直到 `clearBrush()`。

### 坐标从哪来（一个容易重复怀疑的问题）

`pointerdown / pointermove` 用 `event.offsetX / offsetY`，它就是 **renderer 本地 CSS 像素**：
引擎拿 `clientX − 事件层画布的 getBoundingClientRect().left` 算出来，与事件目标无关；
图表所有层的画布尺寸与位置相同，所以它就是 plot 那一套坐标。`worldX / worldY` 反而不能用：
那是过了 scene 矩阵的，而图表层是 `independentTransform`。

它成立的前提是 canvas 没有被 CSS 缩放（client px 与 canvas px 不同就会整体偏）；
playground 里都是自然尺寸摆放。指针离开画布时不会再收到 move，所以额外听了 `pointerleave` 隐藏提示。

### 两个入口共用同一条路径

`hoverAt(px, py)` 与指针事件走同一段代码（事件处理器只负责把 `offsetX / offsetY` 喂进去），
`hitTest(px, py)` 则只是查询。所以用例可以直接调它们断值，不需要造 DOM 事件；
反过来，浏览器里发生的也就是测试里那一段。

## 箱线图：统计归统计，几何归几何

箱线图是“一组观测 → 一个图形”的聚合 mark：不是一行一个箱，而是先分组、再算五数。
所以它拆成两半：

- `stat/box.ts`：`quantileSorted` / `boxStats`（五数 + Tukey 栅栏内的异常值）/ `groupBox`，只做“观测 → 五数 + 异常值”，不碰几何，
  小提琴图、误差棒就复用它算出的五数；
- `mark/box.ts`：`createBoxMark` 把五数摊成一条 path。

**一个类别一个节点、一条 `d` 画完整个箱**：箱体（闭合矩形）、中位线、上下须、须帽、异常小方块
全在同一段 path 里。这是有代价的取舍：整箱只有一种 `fill` + 一种 `stroke`，
**中位线没法单独加粗着色**，异常点也不能单独命中。要那种效果就叠子层——
`children: [{type: 'box'}, {type: 'point', ...}]`，正好复用上面那套 mark 组合。

**五个统计量必须共用一个值标度实例**，否则箱体和须会错位。`boxValueChannels` 只给值轴挂实例，
其余四个通道只给字段名——插件只在 `spec.scale` 存在时才建标度，没有实例的通道值原样进 `row.values`：

```ts
// boxValueChannels 产出的形状（简化）
channels[names.min] = {field: names.min}; // 无 scale → 不建标度
channels[valueAxis] = {field: names.q2, scale: instance}; // 值轴只有这一份
```

**须端取栅栏内最远的实际观测**，不是栅栏本身。常规数据上与“直接画栅栏”等价；`IQR = 0` 时分叉：
退化成一个点时须端退回中位数，否则同一个值会既当须端又当异常点。

**箱宽来自类别标度的 `bandwidth()`**，`width` 是它的比例。用 `pointScale` 会退化成 1px——
不是 bug，但图上等于看不见。

**已知边界**：值域默认取「须端 ∪ 异常点」，所以极端异常点正好落在域边界上，
它的小方块有一半在 plot 外。这是域语义（保证异常点不被排除）与 plot 裁剪之间的缺口，
要垫开就由调用方显式给 `domain`，或者等 plot 裁剪落地。

## 小提琴图与误差棒：统计出形状，mark 只摊开

这两个 mark 接的是同一条边界：**形状由统计算好，mark 不估核、不定带宽、不算分位数**。

`stat/violin.ts` 的 `kernelDensity` 只做密度，`groupViolin` 再把 `boxStats` 的五数拼进来——
所以同一批行可以同时喂给 `violin`（轮廓）与 `box`（内箱），不用算两遍，也不会两处口径打架。
轮廓与内箱是两个子层，节点各自独立：

```js
children: [{type: 'violin', id: 'shape'}, {type: 'box', id: 'inner'}],
marks: [createBoxMark({width: 0.12, fill: 'none', outlierRadius: 0})], // 内箱换成细线
```

**带宽只给一个公认起点。** 缺省用 Silverman 经验式 `0.9 · min(σ, IQR/1.34) · n^(-1/5)`；
真正的带宽选择（交叉验证、手挑）属于分析，传 `bandwidth` 就是调用方的决定。
观测少于 2 个、或全部取值相同时不画：那时 σ 与 IQR 都是 0，密度退化成一根没有宽度的尖刺，
画出来是一条竖线，容易被读成“这里有个峰”。

**采样点是给定的，不随画布宽度变。** `steps`（默认 32）决定轮廓有多少折点，
网格向两端各外延 `extend` 个带宽（默认 2）——不外延两头是平的切口，外延太多会拖出两根细长的针。
`steps` 与画布宽度无关，所以任何尺寸的图都能逐值复现，不需要量任何文本。

**宽度按谁归一是一个口径选择，两种读法互斥。**

| 模式               | 归一                      | 读法                                               |
| ------------------ | ------------------------- | -------------------------------------------------- |
| `'shared'`（默认） | 各组共用一个 `maxDensity` | 更宽 = 密度更高 = 分布更集中；峰高可与别组比       |
| `'own'`            | 每组按自己的峰高          | 每根都占满自己的带，只比形状；“更宽”不再有任何含义 |

playground 的 violin 页量过这件事：各组样本量都在 40 上下（A 班 50），双峰的 A 班峰高只有最窄的 D 班的 42%——
两簇各占一半质量，峰自然矮一半。这是**正确读数**，不是画错了。

**一条 path 就是一个 fill + 一个 stroke**，和箱线图同样的取舍：轮廓没法单独给中位线上色，
要区分就叠子层。反过来，`normalize` 只影响宽度，不改形状。

误差棒更小一号：`stat/error.ts` 的 `errorStats` 出中心与区间，`mark/error.ts` 把
lo→hi 一条竖线加两个端帽画成一条 path（`fill: 'none'`，三个子路径）。
口径 `sd / se / ci / iqr / minmax` **没有类型默认值**——同一份数据选 sd 还是 se 差 √n 倍，
所以只有 `groupError` 便捷取 `se`，`errorStats` 必须显式写。

- 样本标准差用 `n − 1`；单观测返回 0 而不是 NaN。
- `ci` 的倍数是 1.96（95% 正态分位数），不做 t 分布修正：样本量自己通过 `se` 收窄，
  要不要改用 t 分位数是统计口径，由调用方在拿数之前定。
- 区间零宽（例如单观测）画成一个十字而不是隐掉：不是“没有误差”，是“按这个口径算出来是 0”。
- 均值点不在这个 mark 里：一条 path 只有一个 fill，画点会把三条线段一起填成多边形，
  所以均值交给 `point` 子层（`charts/errorbar.js` 就是这么叠的）。

**过渡上的差异**：误差棒的 lo / hi / center 都是数值通道，`transition.update` 与 `reflow` 照常工作；
小提琴不行——轮廓的采样点是数组，值插值只处理「两边都是有限数值」的通道，
换数据时轮廓会直接换成新形状（标度变化仍然逐帧插，因为几何是重算出来的）。

## guides：轴、网格、图例

guide 不是第四种 mark。mark 关心「数据长什么样」，guide 关心「坐标怎么读」，两者的输入不同：
mark 每行求值一次，guide 每次 `render` 求值一次、产出几十个节点。

求值拆成两步，因为只有第一步值得测：

```ts
// 纯函数：标度 + plot + 选项 → 节点清单（id / 落在哪层 / 属性 / 几何）
const specs = buildGuides([{type: 'axis', axis: 'x', size: 32, tick: {maxLabels: 12}}], {coord, plot, scales, dpr});
```

`GuideSpec` 有四个成员：三种内置（`axis` / `grid` / `legend`）加一种 `custom`。`custom` 只多一个求值函数，走的是同一条路——求值成 `GuideNodeSpec[]` 之后，建节点、按 id 复用、分三层、淡入淡出全都一样，不是旁路。自定义 guide 的颜色也不从 `ctx` 取：与网格的 `stroke`、轴的 `line.color` 同一惯例，样式是闭包进来的选项（详见 [自定义 mark 与 guide](./custom)）。

同一份输入永远给出同样的坐标——没有字体、没有语言、没有 `measureText`，所以轴的每个刻度位置都能在单测里逐值断言。
第二步（建节点、按 id 复用、销毁）归插件：`render()` 里 marks 算完再求一次 guide，刻度和柱子必然是同一套映射。

API 全显式，没有一项来自文本测量：

| 选项                                           | 作用                                                   | 缺省                             |
| ---------------------------------------------- | ------------------------------------------------------ | -------------------------------- |
| `size`                                         | 轴带厚度（标题位置、调用方据此扣出 plot）              | 28                               |
| `tickLength`                                   | 刻度线长度                                             | 4                                |
| `label.offset`                                 | 标签离刻度线末端的距离                                 | 6                                |
| `label.anchor` / `label.baseline`              | 文字锚点；x 轴 `middle`/`hanging`，y 轴 `end`/`middle` | —                                |
| `label.rotate`                                 | 旋转角（度），绕锚点转                                 | 0                                |
| `tick.count` / `tick.interval` / `tick.values` | 刻度怎么来                                             | 按轴长推 `inferTickCount`        |
| `tick.maxLabels`                               | 标签上限                                               | `min(像素槽位, ⌊轴长 / minGap⌋)` |
| `stroke` / `dash`（grid）                      | 网格线样式                                             | `#eef1f5` 实线                   |
| `itemWidth` × `itemHeight`（legend）           | 图例每一格                                             | 96 × 20                          |
| `side`                                         | 画在哪一侧（x 轴 bottom/top，y 轴 left/right）         | x 走下边、y 走左边               |
| `child`                                        | 读哪个 mark 子层的标度（双轴的右轴靠它）               | 图级（第一个子层）               |

**标签数量由像素定，不由数据量定。** `defaultMaxLabels` 取「`scaleResolution` 报的像素槽位」与「轴长 / `minGap`」的较小值，
超出就按等步长抽样、补上末位。500 个类别、600px 的轴，画出来是 25 个标签而不是 500 个（单测钉的就是这个数）。

**落在轴长之外的刻度不画**：它的位置由 `map` 外推得到，轴线上根本没有这一段，画出来就是悬在图上方的数字。
判据只看这一段像素（`0 ≤ position ≤ 轴长`，带 1e-6 容差），不看数据在不在域里；
刻度在 id 里用的下标是**过滤前**的位置，所以一条刻度越界不会让后面所有 id 整体前移。

**图例不做自适应。** `x` / `y` 是整块左上角，`itemWidth × itemHeight` 是每一格；文字比格子长就溢出，
与标题带、轴带同属「尺寸是给定量」：调大格子或者自己截断标签，不要反过来在渲染时去量。

### 双轴：`side` 与 `child`

一条轴只有两个额外自由度：画在哪一侧（`side`）、读哪一套标度（`child`）。两个合起来就是双轴：

```ts
guides: [
  {type: 'axis', axis: 'y', side: 'left', size: 40, tick: {interval: 25}, title: {text: '销售额'}},
  {type: 'axis', axis: 'y', side: 'right', child: 'rate', size: 40, tick: {interval: 20}, title: {text: '占比'}},
];
```

**`side` 是纯镜像，只有一个符号在变。** 轴线朝外推、刻度朝外伸、标签朝外挂，三个方向由一个 `dir` 同时决定，
所以不会出现“轴线在右边、刻度还朝左”这种只镜一半的情况。两轴的基准方向不同：x 轴下边是 `+1`（向下），
y 轴左边是 `-1`（向左），换到 `top` / `right` 时各自取反。默认 baseline 也跟着换：下边的字用 `hanging`（向下挂）、
上边的字用 `auto`（alphabetic，压在锚点上方），否则会盖住轴线。

**`child` 决定读哪套标度。** 不给就是图级那份（第一个子层的视角）；给了就取那个子层的 `scales`——
双轴图里两个子层的 `y` 是两个实例、两个域，所以同一个数值在左右两边的高度不同。
子层不存在时**一个节点都不产出**，并记进 `chart.guideChildMisses`：拿左轴的数值去画右轴，
比不画更容易被当成对的。`x` 通常在子层间是共用的，所以上下两条 x 轴写不写 `child` 都是同一份实例。

**右侧留白归调用方。** 库不分配 gutter，`plot` 矩形始终是给定的——`side: 'right'` 时得自己把右边留够
（偏移 + 刻度线 + 标签 + 轴带厚度），否则会画到画布外面去。这是“不测量、尺寸显式”的直接后果，
不是待修的缺口：要自动算留白就得先量文本，而那正是这套东西拒绝做的事。

默认 id 也随之带上边：不写 `side` 仍是 `axis-y`，写了就是 `axis-y-right`——双轴的两条 y 轴天然拿到两个名字，
不靠重名加序号去区分左与右。

## 五层

插件声明五个图层（`Plugin.layers`），`app.use()` 会按 zIndex 排序后逐个 `acquireLayer`：

| 层              | zIndex | pointerEvents | 逐节点裁剪 | 内容                             |
| --------------- | ------ | ------------- | ---------- | -------------------------------- |
| `chart:grid`    | 0      | 关            | 开         | 网格线                           |
| `chart:marks`   | 1      | 开            | 开         | 柱子、折线、点、箱               |
| `chart:labels`  | 2      | 关            | **关**     | 刻度文字、轴标题、图例文字       |
| `chart:guides`  | 3      | 关            | 开         | 轴线、刻度线、图例色块           |
| `chart:overlay` | 4      | 关            | **关**     | tooltip 盒子 / 十字准线 / 刷选框 |

**网格必须在 marks 之下**：横线压在柱子上会把柱子切成条纹。这是分层问题，调 z 序参数解决不了。

**labels 层关掉逐节点视口裁剪**：`TextShape` 默认没有 `measure`，也就没有包围盒，而 `#cullViewport` 对空 bbox
是「保留」——逐节点比一遍视口只是白算。这层能这么配的前提是标签数量被 `maxLabels` 定死了：它是 `O(ticks)`，不是 `O(数据行)`。

**guides 层不能和 marks 共用一个裁剪框**：刻度标签、轴标题、图例都在 plot 之外。plot 裁剪因此只能挂在
marks 节点上（逐节点 `attrs.clip`），一旦挪到层上，轴上的文字会一起被裁掉，见下一节。

三个共同约束：

- 都低于 selection 的 `zIndex: 10`，选中框永远压在图上。
- 五层都设 `independentTransform = true`，`scene` 的缩放平移对图表无效（同一个 App 里装了 zoom 插件也一样）。
- 只有 marks 层接受指针。`setPointerEvents(false)` 会向下传播给子节点，`Node.hit` 首行就返回。
  **逻辑命中不依赖这一条**：它读的是标度与数据，与哪个节点在指针下面无关。

`default` 层固定占着 0，所以实际 `layerIndex` 从 1 起（grid=1、marks=2、labels=3、guides=4、overlay=5）；相对顺序才是语义，
测试断言的就是这组具体值。

分层真正的收益不只是 z 序，而是**脏标记隔离**：每层的 `sign()` 独立，改标签颜色时 marks 层不重绘。

**改几何不靠 `node.setDirty()`。** `dirty` 与 `shape.needUpdate` 在引擎里是两件事：前者决定层要不要重排渲染队列，后者决定路径与包围盒要不要重算。形状的 `from()` / `options()` 自己置 `needUpdate`，`Node.sign()` 又把它和 `attrs.needUpdate` 一起汇总进层的 `sign()`——所以 mark、guide、tooltip、刷选框改完参数就能重绘，chart 侧不再补 `setDirty`。反过来才是坑：绕过 `from()` 直接写 `shape.x = …`，画面会重画而包围盒停在第一组参数，裁剪、`getWorldBBox()`、渐变区域读的都是它。

### 成本与限制

**一个图表 App 有七张全尺寸画布。** `App` 构造时就建 `default`（0）与事件层（`__event__`，99999），
chart 再占 1–5 这五张；每张都是整幅大小，不是按内容裁过的。800×600 @ DPR 2 时单张位图
1600×1200×4 ≈ 7.3 MiB，七张合计 **51.3 MiB**（十进制 53.8 MB）。仪表盘是一个图表一个 App，
这笔开销按图叠加——框架没有「多图共用一张画布」的方案，共享画布要先有一层按矩形分区的编排，
而分层的脏标记隔离正是现在这份简单性的来源。

**一个 App 只装一个 chart。** `App.use()` 按插件名去重，第二个 `chartPlugin()` 只会
`console.warn('Plugin "chart" is already registered.')`，之后什么都不装；层名也固定是 `chart:*`。
多图 = 多个 App 各自 mount，没有多实例方案。

**配置漏写现在会报一句。** 没有 `coord` → 不建 cell，一张空图；通道给了字段却没给 `scale` →
节点建出来但 `visible = false`（`project()` 对 `undefined` 标度返回 `undefined`，mark 据此隐藏）。
两种情况都在 `render()` 时 `console.warn` 一次（`[rendx-chart-plugin]` 前缀，同一个问题只报一次，
`warnings: false` 整体关掉）。判据是**每个子层生效的那张表**，不是图级那份：组合图常把标度写在
子层的 `channels` 里，拿图级表判断会误报。

不报的那一类依然安静：标度给了、但域算出来是空的（这个字段全是缺值）。那时不画是对的——
那是数据的问题，不是配置的问题。

## 模块划分：插件只做编排

`plugin.ts` 现在只留三件事：**数据域**（域 / 窗口 / 标度 / 逻辑命中）、**编排**（每帧按顺序调谁）、
对外 API。另外三块各一个文件，各有自己的状态：

| 文件                        | 管什么                                           | 自己持有的状态                                              |
| --------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `transition/engine.ts`      | marks 的进 / 退、值过渡、标度重排：一条时间轴    | `fades`、`updateTweens`、`seriesTweens`、图级 `graphLayout` |
| `guide/renderer.ts`         | guide 节点生命周期：求值 → 按 id 复用 → 进出过渡 | 节点表、guide 自己的过渡表、每帧标度缓存、`misses`          |
| `interaction/controller.ts` | 提示与刷选框的节点，加上指针状态机               | `pointer` / `hover` / `tip` / `brush`                       |

它们与插件之间只有**一个方向**的接口：`TransitionHost` / `GuideRenderHost` / `InteractionHost`。
全是函数而不是字段快照——面板、标度、plot 每帧都在变，传值就得复制一份，而“两份状态要同步”
正是这类拆分最容易埋下的 bug。

拆的判据不是行数，而是**谁必须和谁同时改**：

- 进、退、值与映射共用一条时间轴（同一子层必然同帧开始、同帧结束），拆成三个对象就得再同步一遍进度；
- guide 的节点表与“哪些还在淡出”必须一起看，否则复用会挑到正在退场的节点；
- 提示与刷选框共用指针状态：拖刷选时收起提示、松手后再弹，是同一个状态机的两条边。

共享的形状（`MarkCell` / `FacetPanel` / `Fade` / `LayoutTransition`）在 `internal/state.ts`，
`opacity` 的四件套（读 / 写 / 留底 / 还回去）在 `internal/node.ts`——两处过渡都用它，
“原来没有 `opacity` 就要删键而不是写 1”这条才不会某一边漏掉。
`options.ts` 只放公开类型、零运行代码：子系统要读 `transition.stagger`、`transition.exitOnReflow`，
而它们不该反过来 import 插件本体（那会绕成环）。

### 覆盖层节点：常驻，显隐切 `display`

提示框、准星、刷选框建一次就挂在 `chart:overlay` 上，收起是 `setDisplay(false)` 而不是摘层——
与 `selection` 的框选矩形、`connect` 的预览线同一条约定（`docs/guide/overlay-nodes.md`）。
两个理由：拖动时 `selection` 的覆盖层每帧刷新，建/拆是每帧分配；而离层的节点 `parent` 为 null、
`display` 仍是 true，外部按 `display` 判断会得到反的答案。

`interaction/controller.ts` 里因此有两个口径：字段（`#tip` / `#brushRect`）是池，
`tooltipNodes` / `brushNode` 两个 getter 只报「现在画着」的节点。刷选框的样式每次绘制从
当前 `brush` 配置取；一次没过阈值的手势不碰上一次留下的框。

## 双后端：同一份场景跑两遍

`canvas` 与 `svg` 两套渲染器的**输入是同一批数字**（引擎逐节点调 `rect` / `path` / `text`…），
所以「比调用参数」只是在证明一个恒等式。真正会分叉的是每个后端各自的翻译：

- canvas 在 `packages/canvas/src/attributes.ts` 里**按白名单读键**：`strokeWidth` → `ctx.lineWidth`。
  白名单里没有的键不报错、不警告，`ctx` 保持默认值，画出来一切「正常」。
- SVG 把每个键 `camelToKebab` 之后 `setAttribute`：`strokeWidth` → `stroke-width`。
  写错的键会留下一个不存在的属性（`line-width`），浏览器同样静默忽略。

`lineWidth` 就这么活了很久：折线、轴线、箱线图、tooltip 准线的线宽一直是 1，两边的图都看不出问题。
`tests/backends.test.ts` 因此不比参数，而是比**两个后端的输出**：

- canvas 侧换掉 2D 上下文，在 `fill()` / `stroke()` / `fillText()` 那一刻快照 ctx 状态
  （那正是光栅化器读它的时刻），`fill` + `stroke` 两次调用合并成一个节点；
- SVG 侧遍历真实 DOM，累积祖先 `<g>` 的 `transform`，读叶子元素的属性，`clip-path` 回查 `defs`；
- 两边归一到同一套词汇：kind / geometry / matrix / fill / stroke / strokeWidth / alpha /
  textAnchor / baseline / clip，逐节点比较，差异按人可读的句子列出。

覆盖的场景：五种形状各一个（属性给全）、真实图表（柱 + 线 + 轴 + 网格 + plot 裁剪）、
进场过渡的中间帧（这一帧里每个节点的透明度都必须是 0.5）、facet 三格（一份多矩形裁剪）。
另有一条**属性白名单**：SVG 元素上出现任何非标准属性名就失败——这是唯一能挡住
「写了个两边都不认识的键」的断言，因为这种错法在两侧都不产生任何可比的数值。

这类测试很容易把自己骗过去，所以留了两条自检，都实测过：`diffBackends` 在人为改色 / 挪 1px /
改线宽 / 删一个节点时必须各报出一句；把 `strokeWidth` 写回 `lineWidth` 时，白名单只报一句
`expected [ 'line-width' ] to deeply equal []`；把 canvas 的 `textAnchor` 映射注释掉，
逐节点比对报 `textAnchor：canvas start ≠ svg middle`。

一个前提：场景里的图表代码走 `../src`，而 engine / canvas / SVG 三个包的入口是 `dist`
（`rendx-engine` 的 `main` 就是 `dist/main.cjs`）。改这三个包的 `src` 后要先 `pnpm build`，
否则比的是上一次构建出来的实现——整个测试套都是这个性质，不是这一组独有。

## plot 裁剪

marks 的溢出——固定域之外的柱、`overscan` 多取的行、压在域边界上的异常点——被裁到 plot 矩形内。
默认开，`clip: false` 关掉整个插件，或子层写 `clip: false` 只关它自己。裁剪路径就是 plot 矩形本身：

```ts
// 一份对象，所有 mark 节点共用；id 按插件实例生成，不是写死的常量
{id: 'rendx-chart-clip-3', path: 'M56 28 L616 28 L616 244 L56 244 Z'}
```

三条约束，都是踩过之后定下来的：

- **挂节点，不挂层。** 渲染器本来就是逐节点 `save → clip → transform → draw → restore`，`attrs.clip` 天然可用；
  而 guides 与 labels 在 plot 之外，一旦把裁剪挪到层上，轴上的文字会一起消失。
- **id 按实例唯一。** canvas 的裁剪表是每个 renderer 一张 `Map`，SVG 的 `url(#id)` 却是**文档级**解析。
  写死一个常量 id 时，一个页面挂两张图，第二张的 marks 会引用到第一张的裁剪框，按别人的 plot 尺寸裁。
  所以 id 来自模块计数器，测试钉住「两张图 id 不同、各自只有一份定义」。
- **一份定义，不是 N 份。** `draw()` 是逐节点调过来的，N 个节点就会调 N 次 `clipPath()`。
  canvas 侧重复写进 `Map` 无害，SVG 侧却会真的追加 N 份同 id 的 `<clipPath>`——所以 `SvgRenderer` 按 id 去重，
  `clear()` 时重置去重表（否则第二帧不再写定义，路径改了也不会更新）。

路径按**节点本地坐标**解释：canvas 先 `setTransform(worldMatrix)` 再 `ctx.clip`，SVG 是 `userSpaceOnUse`。
内置 mark 从不给节点设矩阵（坐标全写在 `shape` 上），所以 plot 矩形可以直接当本地矩形用；
自建 mark 若自己 `translate` / `rotate` 了节点，得自己把 plot 反变换后再挂（`chart.plotClip` 给出当前路径）。

裁掉的是**墨迹**，不是数据：柱高仍按真实值算，超出 plot 的那截被切掉。所以「异常点压在域边界上被切一半」
的正解不是关裁剪，而是**调用方给域留余量**——箱线图那页就是这么做的（`boxDomain` 外再扩 5 并取整到 10）。

反过来的例外是点标记：圆有半径，压在图边上时应该整个看得见，所以 `point` 子层写 `clip: false`。
子层级开关存在的理由就是这个——「墨迹比数据点大」是 mark 自身的性质，插件不替它猜。

## 六条已定的约定

**1. 不测量。** 标签宽度由声明推出，旋转角度、tick 数、间隔全部显式传参。重叠不处理，且作为设计结果固定进 golden 图——否则半年后一定有人把测量加回来。

**2. 标签数量是推导量。** `tick 数 = clamp(floor(extent / minGap), 2, maxTicks)`，再加 `maxLabels` 硬上限。节点数是 `O(ticks)`、与数据行数无关：10 万行和 10 行画的是同样多个标签。

**3. 缩放换 domain，不动矩阵。** 图表层的一切几何都由 `scale.map` 推出来，`layer.worldMatrix` 保持单位阵。验收里有一条就是断言它不变。

**4. 不实现 `serialize` / `deserialize`。** 图表的节点是数据的投影，快照应当存输入而不是投影。这两个方法在 `Plugin` 上是可选的，`app.toJSON()` 只收集实现了的插件；引擎还会跳过插件声明过的层（`Plugin.layers`），所以这五层连同里面的节点都不进快照，`restoreFromJSON()` 也不会把它们拆掉。

**5. 命中读 `offsetX` / `offsetY`。** 事件对象同时带 `offsetX`（renderer 本地像素）和 `worldX`（再过一遍 scene 的逆矩阵）。两者在矩阵为单位时相等，一旦 scene 被缩放就会不等，图表侧只读前者。

**6. 线宽写 `strokeWidth`，不写 `lineWidth`。** 渲染层认的是前者：canvas 把它赋给 `ctx.lineWidth`，SVG 把驼峰转成 `stroke-width`。写成 `lineWidth` 两个后端都不认、也不报错，粗细永远停在 1——图表层的线、轴线、刻度线、tooltip 盒子、刷选框全都踩过这一条。现在有一条扫源码的用例挡着：`packages/chart-plugin/src` 里出现 `lineWidth` 就失败。轴线与刻度线各给自己的 `strokeWidth`，加粗轴线不会把刻度一起带着变。

## 像素可表达性

框架不决定窗口与聚合——那是调用方的策略。框架只回答一个问题：**这个映射在这段像素里还能不能分辨**。`scaleResolution(scale, {dpr})` 就是这句话的返回，插件上还有个批量版：

```ts
const {x} = chart.resolution({dpr: devicePixelRatio});
if (x.level === 'warn') console.warn(x.reasons); // 只报警：不拦绘制、不改标度
```

判定分两层，因为这两件事可以分开失败：

|               | 问的是什么                                                   | 由什么决定                                    |
| ------------- | ------------------------------------------------------------ | --------------------------------------------- |
| `level`       | 汇总级别：`ok` / `warn`，省得调用方自己组合两个布尔          | `expressible && visible`                      |
| `expressible` | 每个输入能不能落在一个独立的设备像素上（命中、刻度成不成立） | 类别标度看 `step`，连续标度看反解             |
| `visible`     | 图形本身有没有一个设备像素的墨（柱子会不会淡成背景）         | `band` 看 `bandwidth`，其余由 mark 自己定尺寸 |

**判定是警告，不是门禁。** `level: 'warn'` 时调用方照样可以画：框架从不拒绝渲染、也从不改写标度，更不会因此少建一个节点。算术上映射仍然成立——类别标度的 `map` 是仿射、`invert` 是除法取最近类别，二者互逆且对每个 key 唯一，所以 `warn` 只意味着“一个类别不再独占一个设备像素”，不等于“这个类别不存在了”。

类别标度这两层天然分离：`invert` 是除法，不是几何命中，所以 2000 个类别挤在 600px（间距 0.3px）时——

```text
stepPx = 0.3      expressible: false      画不出来
map('k1234')   → 370.35                    位置仍然唯一
invert(370.35) → 'k1234'                   仍然精确
```

阈值是 **1 设备像素**而不是 1 CSS px：位置用 CSS px 表达，光栅按设备 px 进行，`dpr = 2` 时同一个间距有两倍的可寻址位。600 CSS px、dpr 2 的轴，类别上限是 1200 而不是 600。

| 标度                     | 口径                                                                                   | 报告的量                                  |
| ------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------- |
| `band` / `point`         | `step` 决定寻址、`bandwidth` 决定成像                                                  | `stepDevicePx`、`bandwidthPx`、`slots`    |
| `linear` / `log` / `pow` | 值域中点取相邻一个设备像素反解，差值即密度；连续映射永远单射，只有值域退化时才算不成立 | `domainPerPx`（log 密度不均匀，只报中点） |
| `time`                   | 同上，单位是毫秒                                                                       | `domainPerPx`                             |
| `identity`               | 值即像素，域与像素同单位                                                               | `domainPerPx = 1 / dpr`，`slots` 无意义   |

`ordinal` / `sequential` 不参与判定：它们产出颜色而不是位置，“表达性”是另一个问题（键 → 不同输出），由 `range` 的长度决定。

两条由此派生的规矩：

- **超限只报警，不自动降级。** 拒绝渲染、截断、按像素列聚合成 envelope 都是策略，选哪个属于数据语义，框架不猜。
- **`round` 只在 `step ≥ 1` 时生效。** 0.3px 向下取整是 0，所有类别会塌到同一个点——d3 也 floor，但它没有 `band.invert`，那边只表现为柱宽变 0，到这里是整列命中失效。所以这条护栏写在标度里，不在调用方。

强行在亚像素区间画时，图像会诚实地变得不可读：柱子叠成一整块色带，颜色深浅取决于密度而不是数值，1px 描边还会再叠一层 alpha。真要走这条路，至少得关掉描边并把柱宽取整到设备像素。

## 页面各放什么

示例、性能、机制验证不放在同一个页面里：

| 位置                 | 放什么                                                                                              | 进版本库 |
| -------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| `playground/basic/`  | 引擎与插件示例：目录页 + 用例页（`example.html?id=…`），43 条；`basic/editor.html` 是全功能图编辑器 | 是       |
| `playground/chart/`  | 图表示例：同一个目录页 + 用例页模板，27 张图                                                        | 是       |
| `playground/shared/` | 两节共用的页面骨架（layout / page / catalog / runtime）、版式与 Monaco 环境，免得两边各抄一份       | 是       |
| `bench/browser/`     | 真浏览器性能：`pnpm bench:browser:dev` 起页，10k mark 的建节点 / 首帧 / 增量 / 全量重算 / 清空      | 是       |
| `bench/*.bench.ts`   | 纯函数与整帧基准（`pnpm bench`，happy-dom + 假 Canvas2D）                                           | 是       |
| `.local/lab/`        | 机制探针：可表达性读数、canvas 与 svg 的几何逐值比较、清空后恢复、箱线五数                          | 否       |

分开的理由不是洁癖：示例页是要被人直接抄走的，混进 `performance.now()` 和 `getQueue().length` 就没法看了；
而性能页真要的是一个「确实画出像素」的场景和稳定的计时环境。两边共用一张页面时，最先牺牲的总是示例。

## 用例页为什么是同一份模板

两节曾经是两套排版：basic 是「整屏应用 + 左侧列表切 demo」，chart 是「一图一个 HTML + 侧栏」。
同一件东西（改代码、按 Run、看画布）在两处长得不一样，说明这套排版逻辑被复制了两份，而复制出来的两份注定会漂。

现在两节都是「**目录页 → 用例页（`example.html?id=<id>`）**」，用例页固定四段：介绍、代码与渲染（左右平分、中间可拖）、说明、上一 / 下一。
骨架在 `playground/shared/src/example/`，`basic/` 与 `chart/` 各自只剩注册表与两行入口：

```text
playground/
├── index.html                  入口页
├── shared/src/example.css      两节共用的版式（@import base.css）
├── shared/src/example/
│   ├── layout.ts               顶栏 + main；相对路径只取决于是哪一节
│   ├── page.ts                 用例页：介绍 / 代码与渲染 / 说明 / 上一·下一
│   ├── catalog.ts              目录页：分节卡片
│   ├── runtime.ts              源码字符串 → 真执行（import 重写 + App 回收）
│   └── types.ts                Example / ExampleMeta
├── basic/{index,example,editor}.html + src/{registry,catalog,page}.ts + demos/*.js
└── chart/{index,example}.html        + src/{registry,catalog,page}.ts + charts/*.js
```

加一条示例 = 放一个源码文件 + 在注册表加一条。目录页、上一 / 下一、URL 全部自动带上，不写 HTML，也不改 `vite.config.ts`。

两处取舍值得记下来：

- **用例页不再有侧栏。** 那 216px 直接决定右边放不放得下画布：1440 视口下 50/50 平分后每栏约 688px，减掉内边距还有 656px，640px 的图表示例刚好放得下；留着侧栏就只剩 440px。窄屏下两栏改上下排列，分栏条隐去。
- **一条一页，而不是一页里切 demo。** URL 就是身份（`?id=box` 可分享、可回退），代价是目录与上一 / 下一必须由注册表生成——这正好也是不用维护第二份导航的原因。

### 为什么示例是源码字符串，而不是 `draw()` 模块

先前每页是一个 TS 模块，导出 `draw(container)`；要做成可编辑，就得再写一份"给人看的代码"。
两份一定会漂：改了模块忘了改展示稿，页面上跑的和看到的就不是一回事。
所以现在只有一份——`charts/*.js` 用 `?raw` 导入成字符串，Monaco 显示它，`runtime.ts` 执行它，
`Reset` 也是把编辑器设回它。代价是这些示例不受 `tsc` 与 eslint 约束（跟 `basic/src/demos/*.js` 一样），
换来的是一条执行路径。

## 现在的状态

P3 已落地：四种 mark（bar / point 逐行，line / area 系列）、通道基线、mark traits、批量摘除；之后又补了像素可表达性判定与 `round` 护栏、mark 组合（`children`），以及聚合 mark 的首例箱线图（`stat/box` + `box` mark，可叠均值点）。
P4 第一批是 guides：`axis` / `grid` / `legend` 三个纯函数、多出来的 `chart:grid` 层、标签上限 `defaultMaxLabels`。
第二批是 plot 裁剪：marks 节点共享一份 `ClipPath`（id 按实例唯一）、`SvgRenderer` 按 id 去重、
`Attributes.unclip()`、子层级 `clip` 开关——`overscan` 从这一批起才真有用。
第三批是双轴：轴加 `side`（四侧镜像）与 `child`（读指定子层的标度），子层不存在时那条轴不画并记入
`guideChildMisses`；playground 的 compose 示例从手写文本刻度改成两条真轴。
之后补了两件：**子层顺序在运行中也成立**（`Graphics.add(child, index)`，晚进 / 池里回来的节点插回自己那一段）、
**尺寸编码**（`size` 通道挂 `sqrtScale`，`range` 是半径像素）。
再往后是 **enter / exit 过渡**：只动 `opacity`，退场节点淡完才摘，同 key 回来会复活原节点；
引擎为此补了 `App.onFrame(fn)` 与 `App.advance(time)`，动画的测试不再需要 mock rAF。
数据变化插的是通道值；标度变了默认走 `reflow: 'follow'`（把映射从旧标度插到新标度），
`exitOnReflow: 'remove'` 决定重排那一帧要不要淡出。**guide 跟着同一份混合标度走**：
轴、网格、图例每帧用插值中的标度重算，越出轴长的刻度不画，进出与 mark 用同一份时长。
再往后是**矩形网格**：`facet` 按字段切格，格数变成「子层 × 面板」的 cell；格 rect 与标度共用一段时长，
裁剪路径是多矩形。
再往后是**交互**：逻辑命中（像素→数据，不看节点）、tooltip（第 5 层 `chart:overlay`、尺寸给定量、准线吸在命中行）、
刷选（`pointer-exclusive`，选中是「行」不是「图形」）；命中的行表按数据 / 通道版本缓存，10k 行一次命中 0.17ms。
这一批补完最后两种统计 mark：**小提琴图**（`stat/violin` 核密度 + 五数复用 `boxStats`，一条闭合 path，
宽度按共用的 `maxDensity` 归一）与**误差棒**（`stat/error` 五种口径，竖线 + 两个端帽一条 path）。
再往后是**极坐标**：`arc` mark（饼 / 环 / 玫瑰，角度来自 `[x0, x]`）、折线的 `closed`（雷达）、
以及极坐标下的命中（角度按区段包含、半径过标度 range）；扇区的 `cornerRadius` 由切点解出。
这一批是**双后端一致性回归**：同一份场景在 canvas 与 SVG 各画一遍，逐节点比几何 / 矩阵 /
视觉属性 / 裁剪，另加一张 SVG 属性白名单。
再往后是**系列 mark 的数据过渡**：`line` / `area` 按行 key 逐点插值、每帧重算路径，
新点落在目标值上、走了的点当场离场；系列同时吃 reflow 的混合标度（折线在换域时也逐帧滑）。
之后不动实现，只把示例补齐：**多系列折线**（三条线各一个子层、curve 三种插值）、
**堆叠柱 / 堆叠面积**（行上 `y0` 当基线，三层共用一个标度实例）、**玫瑰图**（`radius: 'value'`）、
**对数轴**（跨四个数量级 + `tick.values`）、**窗口**（4000 行只建一屏，`overscan` / `pad` 补邻点）。
现在 `playground/chart` 的 27 张图覆盖了八种内置 mark、三种坐标系用法、
五种标度（band / point / linear / sqrt / log）、mark / guide / 窗口 / 过渡 / 交互各自的选项，
外加两个扩展点的范例（自定义 mark 与自定义 guide）。
chart-plugin 有 41 个测试文件、659 条用例；全仓 111 个文件、2429 条。

| 已实现                                                                                                  | 未实现 |
| ------------------------------------------------------------------------------------------------------- | ------ |
| `ChartPlugin`（五层、channel 两遍求值、join + 节点池、窗口、逐行/系列两种 mark）                        | —      |
| mark 组合：`children` + 子层各自的通道/标度/join/节点表（双轴 = 两个子层各声明 `y`）                    |        |
| 10 个标度工厂（linear / log / pow / sqrt / band / point / time / ordinal / sequential / identity）      |        |
| `cartesian` / `polar` + `polarRadiusRange`（`Coord.kind` 告诉命中哪一轴是半径）                         |        |
| `arc`：一行一扇区，角度来自 `[x0, x]`、半径取 `y` 标度 range；单条闭合 path，环孔靠反向绕行             |        |
| 极坐标命中：角度按区段包含、半径过 `y` 标度 range（环孔与圆外不命中）                                   |        |
| 逻辑命中：`hitTest(px, py)` 用 invert 反推，类别轴整列可点，连续轴可给 `radius`                         |        |
| tooltip：`chart:overlay` 一层、盒子尺寸全给定量、准线吸在命中行；`format` 自己给内容                    |        |
| 刷选：单轴 / 双轴选区、松手回调 `keys` + 数值区间（类别轴恒 `null`）、占 `pointer-exclusive` 通道       |        |
| `timeInterval` / `timeTicks` / `formatTime` / `formatNumber` / `declareTextSize`                        |        |
| 八种 mark：`bar` / `arc` / `point` / `line` / `area` / `box` / `violin` / `errorbar`（含折线 `closed`） |        |
| `box` 聚合 mark：`groupBox` 五数 + Tukey 栅栏、一箱一节点一条 path、箱子层叠均值点                      |        |
| `violin`：`kernelDensity`（Silverman 起点、`steps` 与 `extend` 给定）+ 五数复用；宽度 `shared` / `own`  |        |
| `errorbar`：`sd / se / ci / iqr / minmax` 五种口径，竖线 + 两端帽一条 path，零宽画成十字                |        |
| 尺寸编码：`point` 的 `size` 通道，半径来自标度的 `range`；缺值退回恒定半径，不藏点                      |        |
| 子层顺序在运行中成立：晚进 / 池里回来的节点插回自己那一段，不盖到上层子层之上                           |        |
| 进 / 退场过渡：`transition` 只改 `opacity`，`App.onFrame` 逐帧推进，`app.advance(t)` 可确定性驱动       |        |
| guides：`axis`（x/y、旋转、标题）/ `grid` / `legend` / `custom`，纯函数求值，标签数量由像素上限定死     |        |
| 双轴：轴 `side` 可四侧镜像，`child` 读指定子层标度；子层不在时那条轴不画并报 `guideChildMisses`         |        |
| plot 裁剪：marks 节点共享一份 `ClipPath`，`clip` 可整图或按子层关，`SvgRenderer` 同 id 只写一份 defs    |        |
| 重排时 guide 同步：轴 / 网格 / 图例每帧用混合标度重算，越界刻度不画，进出走同一份时长                   |        |
| 矩形网格（facet）：格 rect 均分 + 每格一套 cell / 标度 / guide；格数变化与标度共用一段时长              |        |

实测（M3 Max / Node 22 / happy-dom，`pnpm bench`）：

| 场景                                  | 耗时    | 说明                                                 |
| ------------------------------------- | ------- | ---------------------------------------------------- |
| 首帧 10k 柱（全 enter）               | 75–89ms | 计划里写的 60ms **没有达到**，见下                   |
| 全量重算 10k 行几何（节点复用）       | 4.4ms   | 441ns/行，仍在 16ms 帧预算内                         |
| 全量重建 10k 行（全 exit + 全 enter） | 85ms    | 批量摘除前是 138ms                                   |
| 增量 100 → 110（10 个新节点）         | 0.074ms | 节点池的直接证据                                     |
| 折线几何：1 系列 × 10k 点             | 3.1ms   | 10 系列 × 1k 点同样是 3.0ms（随点数线性）            |
| 同上的一次过渡中间帧（每帧重建 rows） | 3.1ms   | 比整轮 `render()`（3.6ms）还便宜：少了 join 与域聚合 |

首帧那 60ms 差在哪里：`Node.create` 本身占 4.6µs/节点（10k = 46ms）、`layer.add` 再占 2.6µs，图表的几何只占 4.4ms。也就是说这是引擎的节点成本，不是图表层的。要真降下来得从引擎侧入手（更轻的节点创建，或分帧创建），不属于 P3。

真浏览器（`bench/browser`，canvas 2D，dpr=2，3 次取中位数）：

| 场景                         | 中位数 |
| ---------------------------- | ------ |
| 建节点 + 几何（10k point）   | 36.4ms |
| 首帧绘制（10k mark）         | 11.4ms |
| 增量 +10                     | 12.4ms |
| 全量重算（key 不变、值全变） | 10.9ms |
| 清空                         | 1.7ms  |

两条从这组数字里读出来的事：

- **增量与全量重算同量级**（12.4 vs 10.9ms）：`render()` 仍是 O(n)，节点池省的是建节点，不是每帧重算。110 行时这点差别被噪声盖住，1 万行才露出来。
- 前一版浏览器页用 bar + 连续 x 轴：柱宽取 `bandwidth()` 得 0，一万个零宽矩形几乎不产生像素——量到的是空转而不是光栅化。现在场景换成 point（半径 2px），页面自带「画布不透明像素」自检（本轮 211446），画不出来就不算数。**柱状 mark 的宽度只能来自类别标度的 `bandwidth()`**，在连续轴上必须自己定宽（或改用 point/line）。

一个因此被修掉的真问题：`Graphics.remove` 用 `indexOf` 找位置，逐个删是 O(n²)——数据从一万行掉到几十行时，这一项会盖过全部几何计算（实测 10k 全清 54ms）。现在超过 32 个节点就改走一次 `removeChildren()`、把留下的重新挂回去，仍是 O(n)，但常数小两个数量级；层上有来路不明的节点时退回逐个删，不动别人的东西。

## 两处刻意与 d3 不同

这两条都有用例钉住，改之前先看清楚：

- **`bandScale.map` 返回带宽中心**，d3 的 `scaleBand` 返回左边缘。要左边缘就 `map(k) - bandwidth() / 2`。
- **`ordinalScale` 遇到未知 key 返回 `undefined`**，d3 会把未知 key 追加进 domain 并循环取色。隐式扩域会让同一份配置在不同调用顺序下画出不同颜色，很难测。

另外时间刻度全部按 **UTC** 计算：同一份数据在 CI 与开发机上必须给出同样的刻度，否则轴没法进快照测试。本地时区显示应该在拿到 `Date` 之后自己做。
