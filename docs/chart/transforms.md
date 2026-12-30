<script setup>
import ChartHarness from '../.vitepress/theme/ChartHarness.vue';
</script>

# 图表数据变换

一张订单表可以用来比较各地区每月的销售额，也可以用来观察每天的销售趋势。在 [`ChartRequest`](./agent-harness) 的 `transform` 数组里按顺序写下处理步骤。每一步读取上一步的结果，最后用**结果表的列名**配置通道、分面和行键。

请求可以引用宿主提供的数据集。解析后得到的 [`ChartSpec`](./configuration) 已经包含结果行和绘图区，不再带有 `transform`。交互预览和 SVG 导出都可以使用这份声明。

## 先试一张堆叠柱状图

下面的示例把 24 条销售记录按产品和渠道汇总成 16 行，画出 8 根柱子。试试切换到窄屏，观察标签的方向。也可以在 JSON 的 `stack` 步骤中加上 `"normalize": true`，再把纵轴格式改为 `{ "type": "number", "percent": true }`，比较不同产品的渠道占比。

<ClientOnly>
  <ChartHarness initial="retail" />
</ClientOnly>

想直接修改源码，可以打开 [Playground 数据变换示例](/playground#数据变换)，切换堆叠方式、排名指标、窗口长度或分箱宽度，查看绘图使用的结果表。

## 按月比较各地区的销售额

原表一笔订单占一行。要让每个月只有一根柱、每个地区只占其中一段，先按月份和地区求和，再按月份堆叠。下例用同一份订单数据生成两种尺寸的 SVG。

```ts
import { prepareChartDataset, prepareChartRequest, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';
import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const orders = prepareChartDataset([
  { month: '一月', region: '华东', sales: 30 },
  { month: '一月', region: '华南', sales: 25 },
  { month: '一月', region: '华东', sales: 15 },
  { month: '二月', region: '华南', sales: 60 },
]);
const datasets = new Map([['orders', orders]]);
const input = {
  data: { dataset: 'orders' },
  transform: [
    { type: 'aggregate', groupBy: ['month', 'region'], sum: 'sales' },
    { type: 'stack', field: 'sales', groupBy: ['month'] },
  ],
  channels: { x: 'month', y: 'sales', color: 'region' },
  mark: 'bar',
  theme: { colorDomain: ['华东', '华南'], palette: ['#167761', '#485999'] },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
    { type: 'legend', x: 0, y: 0, items: [{ label: '华东' }, { label: '华南' }] },
  ],
} satisfies ChartRequest;

const prepared = prepareChartRequest(input, { datasets });
const small = prepared.layout({ width: 360, height: 240 });
const large = prepared.layout({ width: 800, height: 420 });
export const preview = renderChartSVG(small.spec, small.size);
export const report = renderChartSVG(large.spec, large.size);
```

一月华东的两笔订单合计 45。华南的柱段从 45 开始，到 70 结束。对照两步的结果，可以看出为什么堆叠后的 `sales` 不能直接当作各地区销售额。

| 月份 | 地区 | 聚合后的 `sales` | 堆叠起点 `sales0` | 堆叠终点 `sales` |
| ---- | ---- | ---------------: | ----------------: | ---------------: |
| 一月 | 华东 |               45 |                 0 |               45 |
| 一月 | 华南 |               25 |                45 |               70 |
| 二月 | 华南 |               60 |                 0 |               60 |

- **保留原值**　给 `stack` 加上 `as: ['start', 'end']`，再把 `channels.y` 指向 `end`。各地区的销售额仍在 `sales` 中。正数和负数从零向两侧分别累计，`normalize: true` 会把两侧分别归一化到 1 和 −1。
- **配置基线**　最后一步是 `stack` 时，单个柱图或面积图的数值轴若引用堆叠终点，解析器会把起点接到 `y0`。横向柱图的 `valueAxis: 'x'` 对应 `x0`。自动堆叠从零开始，不能使用对数轴。已有相应基线通道或设置了 `mark.options.baselineChannel` 时保留原配置。使用 `children` 组合图形，或在堆叠后继续变换时，需显式配置基线通道。
- **固定颜色**　`channels.color` 选取地区，`theme.colorDomain` 按顺序把地区对应到 `theme.palette`。即使只画二月，华南和同名图例项仍用第二种颜色。色域不改变绘制顺序。要控制每个月内的堆叠顺序，先对聚合结果排序。

`prepareChartRequest(input, { datasets })` 只读取并变换一次数据。容器尺寸变化时再次调用 `prepared.layout(size)`，每次都从原始布局声明出发，两次结果共用同一份只读数据。订单或变换规则变化时，需要重新准备请求。可对照[三种尺寸的排版基准](/benchmarks#同一份订单在三种尺寸下排版)估算重复绘图时节省的计算。

## 用瀑布图拆解门店利润

销售额 92 万元，扣除 60 万元成本得到毛利 32 万元。要把毛利单独画成一根从零开始的柱子，在这一行标记 `subtotal: true`。下一笔人工支出仍从 32 万元开始扣减，付完店租后剩下 9 万元。打开 [Playground 瀑布图](/playground#报表图形)，切换预算和实际金额，看看利润为什么比预算低 5 万元。

```ts
import { parseChartRequest, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

const { spec, size } = parseChartRequest({
  data: [
    { item: '销售', amount: 92 },
    { item: '成本', amount: -60 },
    { item: '毛利', subtotal: true },
    { item: '人工', amount: -15 },
    { item: '店租', amount: -8 },
    { item: '利润', subtotal: true },
  ],
  transform: [{ type: 'waterfall', field: 'amount', total: 'subtotal', as: ['start', 'end'] }],
  mark: 'bar',
  channels: { x: 'item', y: 'end' },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y', tick: { format: { type: 'number', suffix: '万元' } } },
  ],
});
export const svg = renderChartSVG(spec, size);
```

- **累计顺序**　正负变动共用一个余额。按输入顺序计算，需要时先排序。用 `groupBy: ['store']` 可让各店从零独立累计。普通行缺少金额时两个端点都为 `null`，余额不变。
- **合计行**　`total` 指定布尔列名。值为 `true` 时可省略金额，即使提供了金额也不计入余额。标记为 `false`、`null` 或缺失时按普通行处理。
- **读取端点**　省略 `as` 时起点写入 `amount0`，终点写回 `amount`。示例保留了变动额，便于对照成本行的 `amount: -60` 和 `end: 32`。默认柱图提示显示数值轴上的终点。
- **自动基线**　最后一步为 `waterfall` 且单个柱图的数值轴引用终点时，解析器自动将起点接到 `y0`，横向柱图接到 `x0`。已有基线通道或 `baselineChannel` 时保留原配置。自动基线包含零，不能用对数轴。使用 `children` 或后续还有变换时，需显式指定起点通道。

## 只展示最近两天的三日均值

假设每天有一行访问量。要显示最后两天的三日均值，窗口还需要更早的观测。先把日期排成升序，算完均值再按日期倒序取两行，最后恢复时间顺序。

```ts
import { safeParseChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const input = {
  data: [
    { day: '04-02', visits: 20 },
    { day: '04-01', visits: 10 },
    { day: '04-03', visits: null },
    { day: '04-04', visits: 40 },
    { day: '04-05', visits: 50 },
  ],
  transform: [
    { type: 'sort', field: 'day' },
    { type: 'window', op: 'movingAverage', field: 'visits', window: 3, as: 'avg' },
    { type: 'sort', field: 'day', order: 'desc' },
    { type: 'limit', count: 2 },
    { type: 'sort', field: 'day' },
  ],
  key: 'day',
  channels: { x: 'day', y: 'avg' },
  mark: 'line',
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
} satisfies ChartRequest;

const result = safeParseChartRequest(input, { size: { width: 420, height: 240 } });
export const trend = result.success ? result.data.spec.data.map(({ day, avg }) => ({ day, avg })) : result.error;
```

4 月 3 日的空值占一个位置，不计入平均值。4 月 4 日的均值是 `(20 + 40) / 2 = 30`，4 月 5 日是 `(40 + 50) / 2 = 45`。如果整天缺行，窗口会继续向前取行。需要按日统计时，先补齐日期并将缺值填为 `null`。

多家门店的记录可以交错排列。给 `window` 加上 `groupBy: ['store']`，就会按每家门店各自的行序计算。随后执行的 `limit` 仍对整张表生效。同一天有多家门店时，将 `key` 换成唯一的记录编号，或省略它。

## 按问题选择变换

| 目标                       | `type`      | 配置和结果                                                                                                                                                                                            |
| -------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 只保留已付款订单           | `filter`    | `field: 'status', op: 'eq', value: 'paid'`。单值比较支持 `eq`、`ne`、`lt`、`lte`、`gt`、`gte`。集合判断用 `in` 或 `notIn` 并传数组。判断空值用 `isNull` 或 `notNull`，省略 `value`。                  |
| 按销量排名                 | `sort`      | `field: 'sales', order: 'desc'`。默认 `asc`，同值保留原顺序，空值始终排在最后。                                                                                                                       |
| 取第 11 到 20 名           | `limit`     | `offset: 10, count: 10`。默认从第一行开始，先排序再截取。                                                                                                                                             |
| 汇总销售额和订单数         | `aggregate` | `measures: [{ op: 'sum', field: 'sales' }, { op: 'count', as: 'orders' }]`。每组只保留分组列和统计结果。                                                                                              |
| 按月比较各地区占比         | `stack`     | `field: 'sales', groupBy: ['month'], normalize: true`。按当前行序累计，默认起点为 `sales0`，终点写回 `sales`。                                                                                        |
| 追踪收支后的余额           | `waterfall` | `field: 'amount', total: 'subtotal'`。逐行累计增减额，标记为合计的行从零画到当前余额。                                                                                                                |
| 按每 50 元统计订单数       | `bin`       | `field: 'price', step: 50` 生成左闭右开的区间边界 `price0` 和 `price1`。用 `anchor` 指定一个边界，默认 0。再按边界分组计数。                                                                          |
| 计算客单价                 | `derive`    | `op: 'divide', left: 'sales', right: 'orders', as: 'perOrder'`。还支持 `add`、`subtract`、`multiply`。操作数只能是列名或数值常量，缺值和除以零得到 `null`。                                           |
| 将线上和门店两列展开成行   | `fold`      | `fields: ['online', 'store'], as: ['channel', 'sales']`。按所列字段顺序展开，保留其他列。                                                                                                             |
| 把渠道名称转成列           | `pivot`     | `groupBy: ['month'], field: 'channel', value: 'sales'`。渠道值须为合法字符串列名。缺格补 `null`，同月同渠道有多行时先聚合。                                                                           |
| 计算累计、移动平均或增长率 | `window`    | 指定 `field` 和结果列 `as`。累计用 `cumulativeSum`，移动平均用 `movingAverage` 并指定含当前行的 `window`。增长率用 `changeRate`，以组内前 `lag` 行为基期，默认 1。基数为零或任一端缺失时返回 `null`。 |

只算一项时，`aggregate` 可直接写 `sum: 'sales'`，也可用 `mean`、`min`、`max` 或 `distinct`。默认沿用字段名，`as` 可改名。`count: true` 统计所有行，`count: 'sales'` 统计非空行，默认输出列名为 `count`。`distinct` 统计不同的非空值。多项统计用 `measures`，给重名的结果列分别设置 `as`。省略 `groupBy` 时整张表只算一组。

计算环比时，`changeRate` 用本期值减去基期值，再除以基期值。从 80 增至 100 得到 `0.25`，可用[百分比刻度](./configuration#数值轴标签)显示为 25%。每月一行且月份连续时，设 `lag: 12` 即可计算同比。

## 核对字段和结果

- **顺序和类型**　分组按首次出现顺序输出。分组和筛选区分数字 `1` 与字符串 `'1'`，字符串按文本顺序排序。混合列升序依次排列布尔值、数值、字符串和空值。行内缺列与 `null` 等价，空字符串可以作为类别。
- **数值和空表**　数值运算接受有限数字和数字字符串，把空字符串视为缺值。没有有效数值时，求和、均值、最小值和最大值都返回 `null`。计数和去重会计入空字符串。空表经过聚合仍为空表。
- **列名和行键**　非空表中引用整列都不存在的字段会报错。新增列应使用未占用的名称，避开 `constructor`、`__proto__` 等保留名。行键在最终结果中必须唯一，示例中的 `month` 在同月有多个地区时不能单独作为行键。
- **结果规模**　`fold` 最多输出 100 万行。`fold`、`pivot` 和 `aggregate`的输出各自最多 500 万个单元格，包含透视后补空的格子和保留的分组列。

`safeParseChartRequest()` 失败时返回 `error.path` 和 `error.message`。例如，把第二步的 `visits` 写错会定位到 `transform[1].field`。如果只写错了纵轴引用的列名，错误路径是 `channels.y`。

宿主只需要结果表时，可以对可信行和类型为 `readonly ChartTransform[]` 的声明调用 `applyChartTransforms(rows, transforms)`。它不修改输入，筛选、排序和截取会复用原行。外部 JSON 或工具输入请交给[请求解析器](./agent-harness#在宿主中解析和绘制)校验。
