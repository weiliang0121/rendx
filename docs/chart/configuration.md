# 图表配置

[快速开始](./getting-started)用 `chartFromSpec(spec)` 画了一张柱状图。下面继续用 `ChartSpec<T>` 配置双轴、分面和标度。需要取值函数、自定义标记或格式化器时，可以先编译声明，再扩展 `ChartPluginOptions<T>`。两种方式返回相同的 `ChartPlugin<T>`。

要为图表提供[键盘浏览和图表摘要](./agent-harness#键盘浏览和图表摘要)，可设置 `accessibility`。需要让 Agent 生成配置、切换主题、导出图片或在同一页面安装多张图时，见[在 Agent Harness 中绘图](./agent-harness)。

## 用一张图比较销量与转化率

柱形按左轴读销量，折线按右轴读转化率。月份只有一份，两个子层共用它的位置。将下面的图表传给快速开始中的 `app.use(chart)`。

```ts
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const chart = chartFromSpec({
  data: [
    { month: '一月', sales: 120, rate: 0.35 },
    { month: '二月', sales: 180, rate: 0.28 },
    { month: '三月', sales: 150, rate: 0.42 },
  ],
  key: 'month',
  plot: { x: 48, y: 20, width: 380, height: 220 },
  channels: { x: 'month', y: 'sales' },
  children: [
    { type: 'bar', options: { fill: '#83b9ed' } },
    { type: 'line', id: 'rate', channels: { y: { field: 'rate', scale: { type: 'linear', domain: [0, 1] } } }, options: { stroke: '#ad5027' } },
  ],
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
    { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { format: { type: 'number', percent: true } } },
  ],
  tooltip: { width: 120, lineHeight: 16 },
});
```

单个图形使用 `mark: 'bar'` 或 `mark: { type: 'bar', options: { width: 0.8 } }`。组合图使用 `children`，两者互斥。每个子层只替换自己声明的通道，包括该通道的域、标度和基线。未替换的通道沿用图级配置。子层按声明顺序绘制，后画的位于上方。

子层的 `options` 只影响当前图形。同类子层默认依次命名为 `bar`、`bar#2` 等。需要在轴或查询中引用子层时，建议给它明确的 `id`。例如 `chart.scalesOf('rate').y.domain` 返回 `[0, 1]`。

右轴将转化率显示为百分比。悬停在一月时，提示框分别显示 `bar 120` 和 `rate 35%`。通过 `chart.hitTest()` 读取的转化率仍是 `0.35`。

## 字段与默认标度

`ChartSpec` 必须包含 `data`、`plot` 和 `channels`。`plot` 的宽高必须大于 0。直接调用 `chartFromSpec()` 时，`plot.x` 和 `plot.y` 默认为 0。[绘图请求与静态导出](./agent-harness#让预览和导出共用布局)会为缺省坐标预留轴带。

省略 `key` 时以数组下标识别行。指定字段时，字段值应为唯一的字符串或有限数字。`parseChartSpec()` 和 `parseChartRequest()` 会拒绝重复键。直接传给插件时，只有首次出现的行参与节点匹配。

| 配置                                                                 | 求值方式                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `x: 'month'`                                                         | 等同于 `x: { field: 'month' }`。柱形按类别分配带宽，数字年份也按类别排列               |
| `mark: { type: 'bar', options: { valueAxis: 'x' } }`                 | 横向柱用 x 表示数值，用 y 分配类别带宽                                                 |
| `line`、`area`、`point`                                              | x 能全部转成数字时用线性标度，其余按类别分配点位。数字编码可显式选 `point`。y 默认线性 |
| `y: { field: 'sales', baseline: 0 }`                                 | 自动聚合的数值域包含零。柱形的值轴和面积图的 y 轴默认带零基线                          |
| `series: 'store'` 写在 `channels` 中                                 | 用门店字段将行分组，每个系列生成一条线或一个面积节点                                   |
| `color: 'store'` 写在 `channels` 中                                  | 柱和点按门店填色。折线和面积在没有指定系列时按门店分组并取色                           |
| `size: { field: 'visits', scale: { type: 'sqrt', range: [2, 12] } }` | 用访问量控制散点半径。显式设置尺寸标度时需提供范围                                     |

标度可用名称或带 `type` 的对象声明。可选 `band`、`point`、`linear`、`sqrt`、`pow`、`log`、`time` 和 `identity`。时间值用 `Date` 或毫秒时间戳。对数域不能跨过零，需要基线的图形应给出同号的非零基线。

连续标度接受有限数字和可转换为有限数字的字符串。气泡的尺寸与位置使用相同的转换规则。例如，将 `"1"`、`"4"`、`"9"` 传入范围为 `[2, 10]` 的平方根标度，半径依次为 2、6、10 像素。尺寸缺失、为 `null` 或空字符串时，点仍可见，半径回退到 `options.r`，默认 3 像素。

系列和分面使用标量分组。推荐用字符串或有限数字，例如把门店对象的 `id` 单独放到 `storeId` 列。解析器会检查图级和子层最终使用的分组字段，对对象和数组报告具体的行与字段，如 `data[2].storeId`。小提琴图的 `points` 等统计通道仍可接收数组。

省略 `domain` 时换数据会重新聚合。指定 `domain` 后，空数据也可以绘制固定域的坐标轴。位置标度省略 `range` 时跟随绘图区或面板的尺寸。显式 `range` 固定映射范围，`identity` 直接使用已有坐标。

### 固定类别颜色

例如，`channels: { x: 'month', y: 'sales', color: 'region' }` 按地区区分数据。配上 `theme: { colorDomain: ['华东', '华南'], palette: ['#167761', '#485999'] }`，只出现华南的图也会使用第二种颜色。色域只控制取色，堆叠顺序由数据行决定。

- `colorDomain` 中的字符串和有限数字必须唯一，数字 `1` 与字符串 `'1'` 是两个类别。多张图或多个分面共用色域时，列出所有需要固定颜色的类别。
- 配置主题后，图例中与类别同名的文字可匹配颜色，尚未列入色域的名称按图例顺序补入。标签经过翻译或对应数字类别时，可以直接设置图例项的 `color`。
- 折线与面积优先按显式 `series` 分组。标记的 `fill` 或折线的 `stroke` 已经指定时，保留指定的颜色。旧配置如果把 `color` 当作普通数据通道，可改用其他名称来保留原来的绘制方式。

## 在声明上添加函数

`compileChartSpec()` 将声明转换为 `chartPlugin()` 的选项。下面为纵轴添加百分比格式化器。

```ts
import { chartPlugin, compileChartSpec } from '@weiliang0121/rendx-chart-plugin';

const options = compileChartSpec({
  data: [
    { month: '一月', rate: 0.35 },
    { month: '二月', rate: 0.28 },
  ],
  plot: { x: 52, y: 20, width: 400, height: 220 },
  mark: 'line',
  channels: { x: 'month', y: { field: 'rate', baseline: 0 } },
});
options.guides = [{ type: 'axis', axis: 'y', tick: { format: (value) => Math.round(Number(value) * 100) + '%' } }];
const chart = chartPlugin(options);
```

### 直接配置标度工厂

使用 `chartPlugin(options)` 时，`channels` 中的 `field` 可写成名称或 `(datum, index) => value`。也支持通过 `encoding` 和 `scales` 分别设置字段与标度。当数据的类型有歧义时，显式声明 `type`，例如把数字年份用作类别。

| 需求           | 标度                                                            |
| -------------- | --------------------------------------------------------------- |
| 类别柱状图     | `bandScale`，使用 `bandwidth()` 计算柱宽                        |
| 类别折线或点图 | `pointScale`，给类别中心分配位置                                |
| 连续值         | `linearScale`、`logScale`、`powScale` 或 `sqrtScale`            |
| 日期           | `timeScale`，刻度和反解结果为 `Date`                            |
| 已有布局坐标   | `identityScale`                                                 |
| 颜色等非位置值 | `ordinalScale` 或 `sequentialScale`，由调用方或自定义 mark 消费 |

连续域可以通过 `domainRange()` 读取，类别域可以通过 `domainKeys()` 读取。气泡大小映射到半径像素；要让圆面积与非负数值成正比，请使用 `sqrtScale`，并让域和半径范围都从 0 开始。用 `chart.resolution()` 检查像素分辨率，报告区分相邻位置能否独占设备像素，以及柱宽是否达到一个设备像素。报告仅供判断，窗口、聚合与样式由调用方决定。

## 选择与组合 mark

| mark                        | 适用数据                                                                  |
| --------------------------- | ------------------------------------------------------------------------- |
| `bar`、`point`              | 逐行绘制柱或点。柱可通过 `valueAxis` 选择方向，点可按 `size` 通道设置半径 |
| `heatmap`                   | 两个类别轴确定单元格，`value` 决定颜色                                    |
| `line`、`area`              | 按系列绘制，系列身份来自 `series` 指定的通道                              |
| `arc`                       | 极坐标扇区                                                                |
| `box`、`violin`、`errorbar` | 使用统计结果绘制分布、区间和误差                                          |

在 `chartPlugin(options)` 中，单个图形用 `markType` 选择，默认是 `bar`。子层可通过 `definition` 使用独立的 mark 工厂结果，定义的 `type` 必须与子层一致。

堆叠柱或堆叠面积可提供 `y` 与 `y0` 作为每段的终点和起点。手里只有原始行时，可在 `ChartRequest` 中[先汇总再堆叠](./transforms#按月比较各地区的销售额)。要展示每笔收支如何改变余额，用 [`waterfall` 变换生成瀑布图](./transforms#用瀑布图拆解门店利润)。

箱线图、小提琴图和误差棒应先计算统计量，再声明相应通道。值轴的域要覆盖整个区间，例如用箱须两端和异常值确定范围。小提琴图使用 `normalize: 'own'` 时，从各组采样点计算峰值。自定义 mark 与 guide 的入口见[扩展图表](./custom)。

### 分组柱图

比较同一家门店的堂食和外卖订单量时，让每个渠道的柱子都从零开始。给 `bar` 设置 `grouped: true`，用 `color` 指定渠道。下例中南山店只报了堂食，外卖的位置留空。可在 [Playground 报表图形](/playground#报表图形) 中切换横竖方向，也可试用下节的热力图。

```ts
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const orderTypes = ['堂食', '外卖'];
const chart = chartFromSpec({
  data: [
    { store: '湖滨店', channel: '堂食', orders: 820 },
    { store: '湖滨店', channel: '外卖', orders: 510 },
    { store: '南山店', channel: '堂食', orders: 680 },
  ],
  plot: { x: 48, y: 40, width: 320, height: 180 },
  mark: { type: 'bar', options: { grouped: true } },
  channels: { x: 'store', y: 'orders', color: { field: 'channel', scale: { type: 'band', domain: orderTypes } } },
  theme: { colorDomain: orderTypes, palette: ['#167761', '#485999'] },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
    { type: 'legend', x: 48, y: 8, columns: 2, items: orderTypes.map((label) => ({ label })) },
  ],
  tooltip: { width: 120, lineHeight: 18 },
});
```

- **组内位置**　简写 `color: 'channel'` 时，按数据中渠道首次出现的顺序排柱。`color.scale.domain` 固定位置，`theme.colorDomain` 固定颜色。两者使用同一份列表，筛选后各渠道仍容易对照。`width` 相对于单个渠道的带宽。
- **数据粒度**　同一门店同一渠道的多行会重叠。原始订单可先用 [`aggregate`](./transforms#按问题选择变换) 按门店和渠道汇总。
- **横向排列**　交换 `x` 和 `y` 的字段，设置 `valueAxis: 'x'`。将 `tooltip.hit.axis` 设为 `'y'`，即可按门店一次查看各渠道的订单量。

### 热力图

用 `x` 和 `y` 定位星期和时段，用 `value` 表示访问量。周一上午记录了零次访问，显示第一档颜色。周二上午缺测，格子留白。

```ts
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const chart = chartFromSpec({
  data: [
    { day: '周一', period: '上午', visits: 0 },
    { day: '周二', period: '上午', visits: null },
    { day: '周一', period: '下午', visits: 130 },
    { day: '周二', period: '下午', visits: 240 },
  ],
  plot: { x: 48, y: 12, width: 280, height: 140 },
  mark: { type: 'heatmap', options: { palette: ['#c9e8df', '#57ae96', '#116451'], gap: 2 } },
  channels: { x: 'day', y: 'period', value: { field: 'visits', scale: { type: 'linear', domain: [0, 300] } } },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
  tooltip: { width: 132, lineHeight: 18 },
});
```

两个位置通道都用 `band`，数字类别也按行列排列。每个组合准备一行数据。悬停时按行列同时定位，显示原始数值。格间距 `gap` 默认是 1 个逻辑像素，设为 0 可让格子相接。

`value` 默认用线性标度，也可用 `sqrt`、`pow` 或 `log`。标度把数值映射到 `[0, 1]`，再按色表长度等分。上例在 100 和 200 处换色，超出域的值使用首尾颜色。比较多张图时，固定 `value.scale.domain` 和色表。`options.palette` 按低值到高值排列，优先于 `theme.palette`。

## 绘图区、轴与分面

声明式配置默认使用直角坐标。画圆环时指定 `mark: { type: 'arc', options: { gap: 4 } }` 和 `coord: { type: 'polar', innerRadius: 36 }`。用 `channels: { x0: 'start', x: 'end' }` 传入每段累计起止值。等半径扇区的外半径默认是绘图区短边的一半。按数值改变外半径时，设置 `options.radius: 'value'` 并提供 y 通道。内置轴和网格用于直角坐标。

使用 `chartPlugin(options)` 可直接指定坐标系和扩展函数。

- `cartesian(plot)` 将标度空间平移到绘图区。显式布局由调用方预留轴带和图例空间，也可以先用 [`fitChartSpec()`](./agent-harness#让预览和导出共用布局) 从画布尺寸推算。
- `polar({plot, ...})` 将 x 作为弧度，y 作为半径像素。饼图的角度区间可来自 `x0` 和 `x`，雷达图可用闭合折线。极轴和极坐标网格由宿主绘制。
- 圆环可用 `createArcMark({gap: 4, cornerRadius: 6})` 设置 4 像素平行缝。窄扇区会自动收小缝宽。内半径大于 0 时正值 `gap` 优先采用，`padAngle` 仍以弧度设置间隙。
- `guides` 声明 `axis`、`grid`、`legend` 或 `custom`。可用显式刻度值、最大标签数和格式化函数控制轴。自定义 guide 的输出可落在 grid、labels 或 guides 层。
- 启用 `transition.enter` 时，轴、网格和图例会随标记淡入。自定义 guide 可在 `attrs.opacity` 指定淡入终点，省略时淡入至完全不透明。
- `facet` 按字段分组并按 `columns` 排成网格。用 `gap` 指定间距，`titleHeight` 大于 0 时显示标题。`chartPlugin()` 还支持用 `title` 回调自定义标题。`scales: 'shared'` 共用域，`'free'` 按面板计算域。标度工厂应使用传入的面板尺寸作为 range。设置 `guides: 'edge'` 后，横轴只画在最后一行，左轴和右轴分别画在首列和末列。网格仍逐面板绘制，图例整图共用。

同一张图可以声明多条轴或多组网格。例如同时使用 `{ type: 'grid', axis: 'x' }` 和 `{ type: 'grid', axis: 'y' }` 时，默认标识依次为 `grid`、`grid#2`。若要在调整顺序后继续复用对应节点，请给每条 guide 指定唯一的 `id`。同侧多轴可用自动布局分配间距，固定布局需分别设置 `offset`。

### 数值轴标签

在数值轴的 `tick.format` 中传入 `{ type: 'number' }`，即可使用与 `formatNumber()` 相同的选项。比如下面的配置将 `1234.5` 显示为 `¥1,234.50`。

```json
{
  "type": "axis",
  "axis": "y",
  "tick": { "format": { "type": "number", "precision": 2, "thousands": true, "prefix": "¥" } }
}
```

| 选项                            | 显示效果                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `precision`、`trim`             | 小数位数为 0 到 20 的整数，默认 0。开启 `trim` 可去掉小数末尾的零                                          |
| `thousands`、`group`、`decimal` | 开启 `thousands` 后每三位分组。分组符默认是逗号，小数点默认是句点                                          |
| `percent`                       | 先乘以 100，再加百分号。例如 `0.125` 配合 `precision: 1` 显示为 `12.5%`                                    |
| `si`                            | 按数量级缩写为 k、M、G、T、P 或 E。例如 `2500` 配合 `precision: 1` 显示为 `2.5k`                           |
| `compact`                       | 整条轴选用同一单位。`'zh'` 使用万、亿、万亿，`'si'` 使用 k、M、G、T、P、E。不能与 `si: true` 同时使用      |
| `prefix`、`suffix`              | 在正负号之前和完整数值之后添加文字。例如 `prefix: '同比'`、`suffix: '（估算）'` 可显示 `同比12.5%（估算）` |

`compact` 是刻度格式专用选项。`{ type: 'number', compact: 'zh' }` 把 `[0, 5000, 10000]` 标成 `0万、0.5万、1万`。轴根据可见刻度的最大绝对值选择单位，默认从两位小数起尝试，去掉多余的零，并在刻度难以区分时提高精度。指定 `precision` 可以固定小数位，极小的非零值会保留有效数字。悬停提示按当前值选单位，因此同一个数在提示里可能显示为 `5000`。

省略 `tick.format` 时，轴沿用默认刻度文本。数值格式适用于线性、幂、平方根、对数和恒等标度。类别标度即使使用数字作为类别，也保留类别含义。把数值格式用在类别轴或时间轴上时，解析器会指出对应的 `guides[i].tick.format`。

默认悬停提示沿用轴上显式声明的数值或 UTC 时间格式。通常标题取命中轴的值，下面每行取对应子层另一条轴的值。分组柱图按组内类别列出读数，热力图显示两个类别和单元格的值。指定 `child` 的轴优先，未指定 `child` 的轴只影响与第一个子层共用该标度的通道。网格和刻度回调不参与提示格式化。需要自定义提示时，在 `chartPlugin(options)` 中传入 `tooltip.format(hit)`。

### 时间轴标签

时间标度按 UTC 生成刻度和标签。默认标签按域和实际刻度间距选择粒度。同一天内显示时分，需要时加上秒或毫秒。跨日的日内刻度同时显示日期，按日或更长间隔显示日期。JSON 使用 Unix 毫秒时间戳，`tick.interval` 的单位也是毫秒。

例如，下面的折线图每小时显示一个标签，从 `00:00` 到 `02:00`。

```json
{
  "plot": { "width": 320, "height": 120 },
  "data": [
    { "t": 0, "v": 7 },
    { "t": 3600000, "v": 12 },
    { "t": 7200000, "v": 9 }
  ],
  "mark": "line",
  "channels": { "x": { "field": "t", "scale": "time" }, "y": "v" },
  "guides": [{ "type": "axis", "axis": "x", "tick": { "interval": 3600000, "format": "HH:mm" } }]
}
```

`tick.format` 支持的 UTC 时间模板有 `HH:mm`、`HH:mm:ss`、`HH:mm:ss.SSS`、`YYYY-MM-DD` 和 `YYYY-MM-DD HH:mm`，只适用于时间标度。若需其他时区或格式，可在 `chartPlugin(options)` 的 `tick.format` 中传入格式化函数。函数接收原始刻度值和下标，自动时间刻度为 `Date`，按 `interval` 生成的刻度为毫秒数。

## 窗口、过渡与交互

类别窗口按图级 x 通道取值筛选。假设每行代表一家店在某月的销售额，行键为 `门店/月`，横轴取月份。窗口保留一月时，所有门店的一月记录都会保留，`windowRange.end` 统计实际行数。折线与面积图按各自横轴的类别顺序连线。

连续窗口先按图级 x 排序，`window.overscan` 在两侧各多取指定行数。再设置 `window.pad: 1` 时，折线和面积图在每个面板、每个系列内分别补齐两端的邻点。即使某个系列在窗口内没有点，只要两侧都有邻点，跨窗线段仍可见。缺失的 y 仍会断开线段。开启补边时，各面板默认裁剪到自己的绘图区。

逐行标记和 `chart.windowRange` 按全图的 `overscan + pad` 计算，不计系列额外补入的行。两项默认均为 0。

更换数据顺序时，同一 mark 内的相同业务键会复用节点。相同层级的图元按当前行或系列的顺序绘制，后绘制的图元覆盖先绘制的图元。两根柱子重叠时，`scene.pick()` 返回指针下最上面的可交互图元，`chart.hitTest()` 仍可返回该类别的多行数据。

切换分面字段、通道类型或基线后，调用 `chart.render()` 重新计算相应的数据域。空字符串可以独立成组，`null` 和 `undefined` 分面值会被跳过。

| 需求               | 配置或入口                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| 只绘制横轴窗口     | 启用 `window`，传入限定 x 域的标度。类别轴使用保留的类别，连续轴使用区间                         |
| 保持折线跨窗口边界 | 用 `window.pad` 带入相邻点；`window.overscan` 可扩大候选区间。默认均为 0                         |
| 启用数据或布局过渡 | 配置 `transition.enter`、`exit`、`update` 和可选的 `stagger`，时长使用毫秒                       |
| 悬停提示           | 配置 `tooltip`，可用 `format(hit)` 返回逐行文本；`hoverAt(x, y)` 可主动更新                      |
| 区间刷选           | 配置 `brush`，用 `axes` 选择 x、y 或双轴，通过 `brushSelection` 读取选择，用 `clearBrush()` 清空 |

刷选以发起手势的指针为准，忽略次触点。拖动距离超过 `threshold`（默认 3 像素）才显示选框。松手确认后，`brushSelection.keys` 包含映射位置落在指定轴区间内的行键。取消手势时撤销预览，保留上次确认的选区。页面滚动与触控策略见[触屏输入](/api/events#触屏输入)。

### 密集折线与面积图

当窗口内的点数远大于绘图区宽度时，可在 `line` 或 `area` 上设置 `sampling: 'minmax'`，缩短交给 Canvas 或 SVG 的路径。默认保留全部点。下面的图在 800 像素宽的绘图区内显示 5 万个读数。

```ts
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const chart = chartFromSpec({
  data: Array.from({ length: 50_000 }, (_, t) => ({ t, value: 50 + 30 * Math.sin(t / 400) + 5 * Math.sin(t / 5) })),
  plot: { width: 800, height: 320 },
  channels: { x: 't', y: 'value' },
  mark: { type: 'line', options: { sampling: 'minmax' } },
});
```

同一选项可用于 `children[i].options`、`createLineMark()` 和 `createAreaMark()`。仅直角坐标下的线性插值（默认 `curve: 'linear'`）会采样。闭合折线、极坐标和其他插值方式保留完整路径。

采样在窗口筛选、分组和缺值分段之后进行。对每个系列的每一段，将映射后的 x 坐标向下取整，连续落在同一逻辑像素列的点分为一组。折线每组最多保留 4 个点，包括首尾点和 y 的最高、最低点。面积图还保留下边界的极值，每组最多 6 对点。点按原有连线顺序排列。缩放或改变绘图区尺寸后会按新位置重新采样。

采样会省略同一列内的部分波动。需要逐点复现路径时请省略此选项。域计算、逻辑命中、提示和刷选仍使用各自原有的数据行。采样仍需逐行映射坐标，放大查看局部数据时可配合 `window` 减少参与映射的行数。

## 运行时更新与查询

| 接口                                                            | 行为                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `setData(data)`、`setKey(key)`                                  | 替换数据或行身份函数。更新数据时传入新数组，原地修改不会刷新缓存         |
| `setChannels(channels)`、`setScales(scales)`、`setCoord(coord)` | 替换通道、标度配置与坐标系                                               |
| `setFacet(facet)`、`setWindow(window)`                          | 更新分面与窗口，传 `null` 关闭对应功能                                   |
| `register(def)`、`addMark(spec)`、`removeMark(id)`              | 注册 mark 定义并管理子层，`addMark()` 返回 id                            |
| `setGuides(guides)`、`setClip(enabled)`                         | 替换 guide 列表和图级裁剪设置                                            |
| `rowOf(key)`、`keysOf(id?, panel?)`、`nodesOf(id?, panel?)`     | 查询数据行、候选 key 和逐行节点。系列节点用 `seriesNodesOf(id?, panel?)` |
| `scalesOf(id?, panel?)`、`domainsOf(id?, panel?)`               | 查询子层或面板生效的标度与域                                             |

`chart.render()` 根据最新配置重算节点。图表留白时先核对是否已安装、`coord` 是否存在、各子层的 x/y 通道是否有标度。配置警告默认启用，可用 `warnings: false` 关闭。

[图表架构](./architecture)说明这些配置如何影响节点生命周期和绘制顺序。
