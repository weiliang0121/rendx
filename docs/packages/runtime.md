# 图表状态与视图管理

每段对话调用一次 `createFigureRuntime()`。发问时保存图号和版本，收到回复时用原目标提交。用户切图或修改选区后，宿主可以拒绝迟到的回复。

`@weiliang0121/rendx-runtime` 没有运行时依赖，适用于浏览器和 Node.js。只处理数据时，可直接[绑定结果表字段](#绑定结果表字段)、[核算数值](#按分类计算)或[生成新系列](#从现有系列生成新数据)。

## 首次绘图和追问

下面把城市、图形和选区存入 `state`。发问时用户正在看杭州，等待期间打开了宁波，随后又回到杭州，只选中周三。

```ts
import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

interface WeatherView {
  city: string;
  mark: 'line' | 'bar';
  days: string[];
}

const figures = createFigureRuntime<WeatherView>({
  canUpdate: (current, next) => current.city === next.city,
});

const first = figures.apply({
  type: 'append',
  state: { city: '杭州', mark: 'line', days: ['周一', '周二', '周三'] },
});
if (!first.ok) throw new Error(first.reason);
const { target, state } = first.snapshot;

const reply = { type: 'update', target, requireActive: true, state: { ...state, mark: 'bar' } } as const;

// 切换到宁波，杭州图的版本未变，但已失去焦点。
figures.apply({ type: 'append', state: { city: '宁波', mark: 'line', days: ['周一', '周二'] } });
const check = figures.preview(reply);
if (!check.ok) console.log(check.reason); // inactive

// 回到杭州并修改选区，图 0 的版本由 0 变为 1。
figures.apply({ type: 'focus', figure: target.figure });
figures.apply({ type: 'update', target, state: { ...state, days: ['周三'] } });

// 回复基于版本 0。即使焦点回到杭州，也要保留新的选区。
const late = figures.apply(reply);
if (!late.ok) console.log(late.reason); // stale
console.log(figures.active?.state.days); // ['周三']
```

**提交时沿用发问时的 `snapshot.target`。** 如果拿回复到达时的 `active.target` 替换它，就可能把旧结果写到新版本甚至另一张图。选区影响回答时，宿主要把选区变化也作为 `update` 提交。

图号在单个实例内有效。界面可以从 1 开始展示，内部 `figure` 与 `revision` 都从 0 开始。跨对话传递结果时，宿主还要核对会话 ID。把迟到的结果另存为新图时，用 `append` 并传入 `activate: false`，避免切走用户正在看的图。

## 事件和结果

| `FigureEvent<T>` | 必填字段          | 行为                                                           |
| ---------------- | ----------------- | -------------------------------------------------------------- |
| `append`         | `state`           | 追加一张图，初始版本为 0，默认切换到该图                       |
| `focus`          | `figure`          | 切换到已有图，保持版本不变                                     |
| `update`         | `target`、`state` | 目标图号和版本必须匹配，成功后用完整新状态替换旧状态，版本加一 |

`append` 和 `update` 都支持 `activate: false`，即维持当前焦点。`update` 还支持 `requireActive: true`，只有目标仍为当前图时才允许更新。后台刷新另一张图时可以省略 `requireActive`，同时传入 `activate: false`。

- `size` 是图表总数。`get(figure)` 查询指定图，`active` 读取当前图。不存在时返回 `undefined`。
- `preview(event)` 校验并返回预计结果，不分配图号或提交版本。`apply(event)` 在提交时重新检查。两次调用之间可能有其他操作。
- 成功返回 `{ ok: true, snapshot: { target, state } }`。失败返回 `{ ok: false, reason }`，保留原状态和焦点。

| `reason`       | 含义                                         | 宿主可以怎样处理               |
| -------------- | -------------------------------------------- | ------------------------------ |
| `invalid`      | 事件、目标格式或状态无效，也可能在校验中重入 | 检查数据与校验回调             |
| `missing`      | 图号不存在                                   | 检查会话与图号                 |
| `stale`        | 目标版本已改变                               | 用最新选区重新提问，或另存新图 |
| `inactive`     | 要求目标是当前图，但焦点已切走               | 保留焦点，提示用户查看结果     |
| `incompatible` | `canUpdate` 拒绝替换                         | 核对数据来源，必要时另开一张图 |

### 状态和校验

状态使用 JSON 数据。数字必须有限，数组必须连续，普通对象中值为 `undefined` 的可选字段会省略。循环引用、函数、访问器和 `Date` 等实例不能作为图表数据。成功的快照会递归冻结，宿主应构造新状态再提交。画布、插件和文件句柄可以由宿主按图号单独保存。

从外部读取数据时，先限制输入大小，核对会话归属，再用 `validate(state)` 检查每份新增或更新的状态。`canUpdate(current, next)` 用于判断同一张图能否接收这份新状态。两个回调都应同步返回布尔值，避免副作用。回调抛出的异常会交给调用方，当前操作不会提交。

## 交给图表插件绘制

若状态就是 [`ChartRequest`](/chart/agent-harness#约定工具输入)，用 `validate` 在提交前校验完整请求。下面的 Node.js 示例还需要 `@weiliang0121/rendx-chart-plugin`，提交成功后导出两座城市的气温柱形图。

```ts
import { createFigureRuntime } from '@weiliang0121/rendx-runtime';
import { renderChartSVG, safeParseChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const size = { width: 480, height: 260 };
const figures = createFigureRuntime<ChartRequest>({
  validate: (state) => safeParseChartRequest(state, { size }).success,
});
const result = figures.apply({
  type: 'append',
  state: {
    id: 'temperature',
    data: [
      { city: '杭州', temperature: 21 },
      { city: '宁波', temperature: 23 },
    ],
    plot: 'auto',
    mark: 'bar',
    channels: { x: 'city', y: 'temperature' },
  },
});
if (!result.ok) throw new Error(result.reason);
const parsed = safeParseChartRequest(result.snapshot.state, { size });
if (!parsed.success) throw new Error('无法绘制这张图');
const svg = renderChartSVG(parsed.data.spec, { ...size, title: '城市气温' });
console.log(svg);
```

### 整轮流式回复成功后再更新原图

[流式补丁](/chart/streaming)会直接改变传入的 `ChartSession`。要避免过期回复改动画面，先用独立会话接收。

1. 发问时保存 `snapshot.target` 和完整请求。用 [`createChartSession(snapshot.state, { size })`](/chart/agent-harness#更新已有图表) 创建具名会话，再传给 `createChartStream({ session, onError })`。
2. 确认状态为 `done` 且没有错行，用 `session.request` 作为完整新状态，连同原来的 `target` 提交 `update`。只允许更新当前图时加上 `requireActive: true`。
3. 只有 `apply()` 成功后才把新图交给页面。若收到 `stale` 或 `inactive`，保留原图。

使用命名数据集时，宿主要另存数据版本，并在校验、绘制和回放时提供对应的 `datasets`。

## 在另一个宿主回放

Runtime 只保留每张图的最新快照。需要回放时，由宿主按提交顺序记录成功事件，包括切换焦点的操作。保存时复制事件数据，避免原始对象之后被修改。下面的例子在新的实例中恢复两张图和一次后台更新。

```ts
import { replayFigures } from '@weiliang0121/rendx-runtime';
import type { FigureEvent } from '@weiliang0121/rendx-runtime';

const events: FigureEvent<{ region: string; total: number }>[] = [
  { type: 'append', state: { region: '华东', total: 120 } },
  { type: 'append', state: { region: '华南', total: 90 } },
  { type: 'update', target: { figure: 0, revision: 0 }, state: { region: '华东', total: 126 }, activate: false },
];

const restored = replayFigures(events);
console.log(restored.active?.state.region); // 华南
console.log(restored.get(0)?.state.total); // 126
```

`replayFigures(events, options)` 接收可迭代的事件序列。应传入与原宿主一致的校验规则。遇到被拒绝的事件会立即抛出 `RangeError`，包含从 0 开始的事件位置和原因。回退到某一步可以只回放前几条。已有业务归档时，可以将每条记录转换为 `FigureEvent`，按顺序调用 `apply()`。

## 绑定结果表字段

用户问「第二周门店订单比第一周多了多少？」宿主把字段说明交给模型，原始行留在本地。模型选出横轴和系列后，宿主绑定字段并计算两周的差值。

```ts
import { calculateSeries, createSeriesDataset } from '@weiliang0121/rendx-runtime';
import type { SeriesBinding } from '@weiliang0121/rendx-runtime';

const dataset = createSeriesDataset(
  {
    datasetId: 'orders',
    version: 'report-7',
    fields: [
      { id: 'week', name: '周次', type: 'time' },
      { id: 'web', name: '线上订单', type: 'number', unit: '单' },
      { id: 'store', name: '门店订单', type: 'number', unit: '单' },
    ],
  },
  [
    { week: 'W01', web: 182, store: 96 },
    { week: 'W02', web: 224, store: 139 },
  ],
);

// 模型只需要 dataset.schema。下面模拟模型返回的字段引用。
const binding: SeriesBinding = { datasetId: 'orders', version: 'report-7', label: 'week', series: ['store', 'web'] };
const bound = dataset.bind(binding);
console.log(bound.labels); // ['W01', 'W02']
console.log(bound.series[0]); // { name: '门店订单', values: [96, 139] }
console.log(bound.unit); // 单

const delta = calculateSeries(bound, { operation: 'difference', series: '门店订单', from: 'W01', to: 'W02' });
if (delta.operation === 'difference') console.log(delta.value, bound.unit); // 43 单
```

| 接口                                | 行为                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `readDatasetSchema(input)`          | 校验并返回冻结的 `DatasetSchema`。只保留 `datasetId`、`version` 和字段的 `id`、`name`、`type`、可选的 `unit`。可单独用于没有数据行的模型服务。 |
| `createSeriesDataset(schema, rows)` | 创建 `SeriesDataset`。`schema` 是公开说明，`bind()` 读取创建时复制的列。每个字段 ID 对应行对象的同名自有数据属性，未声明的列不会进入快照。     |
| `dataset.bind(input)`               | 只接受 `SeriesBinding` 的四个字段。返回 `BoundSeries`，可直接作为 `SeriesData` 使用。每次返回独立的数组，改动结果不会影响快照。                |

字段 ID 在表内唯一。`category` 和 `time` 列保存宿主已格式化的非空字符串，`number` 列保存有限数值。创建时检查每一行的所有声明列。绑定时要求所选横轴的标签不重复，至少选一个数值系列，显示名称各不相同，单位一致。省略单位与空字符串都表示无单位。时间标签沿用原文和行序。

宿主负责选定可访问的行列、定义指标和分配版本。数据或字段含义变化时应创建新版本并在当前快照上核对回复。复用相同 ID 和版本无法发现内容变化。版本号不授予访问权限。用户问题和字段说明也可能包含敏感信息，发送前由宿主决定公开范围。

`bind()` 不接受图形、筛选、排序、计算式或内联数据。宿主单独解析图形，用返回的系列构造 [`ChartRequest`](/chart/agent-harness)。需要缩短分类和系列名称时，可[按 ID 引用](#引用数据集、分类和系列)。[示例](../playground#绑定结果表字段)展示了如何切换字段。

## 按分类计算

两支探头在同一阶段最多相差多少度？两个系列使用同一组分类标签，`maxGap` 逐项取绝对差，再返回最大值及全部并列标签。

```ts
import { calculateSeries } from '@weiliang0121/rendx-runtime';
import type { SeriesData } from '@weiliang0121/rendx-runtime';

const probes: SeriesData = {
  labels: ['点火', '升温', '保温', '冷却'],
  series: [
    { name: '探头甲', values: [-1.5, 0, 1.25, -0.5] },
    { name: '探头乙', values: [0.5, -0.25, -1.5, 0] },
  ],
};

const gap = calculateSeries(probes, { operation: 'maxGap', series: '探头甲', other: '探头乙' });
if (gap.operation === 'maxGap') console.log(gap.labels, gap.value); // ['保温'] 2.75
```

每次调用都要给出 `series` 名。输入为 `SeriesData`，查询为 `SeriesQuery`，返回的 `SeriesResult` 保留 `operation`，可据此缩小类型。

| 操作         | 其他参数                   | 计算结果                                                                    |
| ------------ | -------------------------- | --------------------------------------------------------------------------- |
| `sum`        | 无                         | 系列所有值的合计 `value`                                                    |
| `difference` | 分类名 `from`、`to`        | 终点减起点的有符号差值 `value`                                              |
| `maxGap`     | 第二个系列名 `other`       | 同一分类下的最大绝对差 `value` 和对应的 `labels`                            |
| `rank`       | `order` 为 `asc` 或 `desc` | `rows` 含分类名、数值和从 1 开始的名次。并列保持原顺序，名次按 1、1、3 排列 |
| `share`      | 分子所在的分类名 `label`   | 该项占本系列合计的百分数 `value`，例如四分之一返回 25                       |

宿主决定范围和单位。要计算选区，先按原顺序筛选标签和每条系列的对应值。输入必须至少有一个分类，分类名与系列名各自非空且唯一，数值必须有限、数量与分类一致。占比要求参与计算的值均非负且合计大于零。无效输入、找不到指定系列或分类、结果溢出时会抛错。

计算不改变原数据，也不需要创建图表或推进版本。内部按输入数字的十进制表示对齐后用 `BigInt` 做加减和比较，输出仍为 JavaScript `number`，展示精度由宿主决定。

## 从现有系列生成新数据

`transformSeries(data, plan)` 接受与 `calculateSeries()` 相同的 `SeriesData`。返回的 `labels` 和 `series` 是独立副本，`skipped` 只列出计算变化率时缺少基期的分类。它不会修改输入、创建视图或改变图号。

下面这组月度订单缺少 3 月。计算环比时，4 月找不到上月数据，5 月仍然可以和 4 月比较。

```ts
import { transformSeries } from '@weiliang0121/rendx-runtime';
import type { SeriesData, SeriesTransform } from '@weiliang0121/rendx-runtime';

const orders: SeriesData = {
  labels: ['2025-12', '2026-01', '2026-02', '2026-04', '2026-05'],
  series: [{ name: '订单量', values: [80, 100, 90, 120, 150] }],
};
const plan: SeriesTransform = { change: 'previous' };
const result = transformSeries(orders, plan);

console.log(result.labels); // ['2026-01', '2026-02', '2026-05']
console.log(result.series[0].values); // [25, -10, 25]
console.log(result.skipped); // ['2025-12', '2026-04']
```

操作按下表从上到下执行，字段的书写顺序不影响结果。每步均可省略，传入 `{}` 会得到原数据的副本。

| 字段                    | 规则                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `series`                | 按给定名称和顺序保留系列。后续筛选和排序只能使用保留下来的系列。                                                                         |
| `labels`                | 按名称选取分类，保留原图顺序。分类和系列均不允许重名或引用不存在的名称。                                                                 |
| `filter`                | 用 `{ series, op, value }` 对一个系列设置阈值，整行保留或剔除。`op` 可选 `gt`、`gte`、`lt`、`lte`、`eq`、`neq`。                         |
| `groups` 和 `aggregate` | 同时提供。按 `{ name, labels }` 数组的顺序输出各组。组名唯一，筛选后每个分类恰好归入一组。各系列分别计算 `sum`、`mean`、`min` 或 `max`。 |
| `change`                | `previous` 比上一个日历期，`year` 比去年同期。按时间升序返回百分数，25 表示增长 25%。                                                    |
| `sort`                  | 用 `{ series, order }` 指定排序系列及升序 `asc` 或降序 `desc`。相等时保留上一步的顺序。                                                  |
| `limit`                 | 正整数。保留前几项，包括并列时也按指定数量截取。                                                                                         |

计算变化率时，分类或聚合后的组名须统一使用 `YYYY`、`YYYY-Qn` 或 `YYYY-MM`。先筛选再找基期，因此选取时间范围时要保留比较所需的上一期。计算公式为 `(本期值 − 基期值) / 基期值 × 100`。任何系列的基期值小于或等于零、最终没有可用分类、参数无效或数值溢出时，整次操作抛错。聚合和变化率按十进制计算。两个结果转成 `number` 后相同，排序时仍会比较原分数，只有确实相等才沿用输入顺序。截取按这一顺序执行，返回值保留 `number` 精度，单位与显示位数由宿主决定。

要保留原图，可以用 [`append` 事件](#事件和结果)将变换后的数据另存为一张图。需要直接处理由字段组成的原始记录时，参阅图表插件的[数据变换](/chart/transforms)。

## 引用数据集、分类和系列

用 `createSeriesReferences(data, namespace?)` 为一份有序的 `SeriesData` 生成 `SeriesReferences`。宿主保管原始数据，向模型提供 ID 与原名的对应表。收到引用时，先核对数据集，再查本次快照的分类和系列。

```ts
import { createSeriesReferences } from '@weiliang0121/rendx-runtime';
import type { SeriesData } from '@weiliang0121/rendx-runtime';

const stock: SeriesData = {
  labels: ['靛蓝', '靓蓝', '蓝灰'],
  series: [{ name: '余量', values: [18, 4, 63] }],
};
const ids = createSeriesReferences(stock, '库存/克');
const labels = new Map(ids.labels.map((id, i) => [id, stock.labels[i]]));

function resolveLabel(datasetId: string, labelId: string) {
  if (datasetId !== ids.datasetId) throw new Error('数据已变化');
  const label = labels.get(labelId);
  if (label === undefined) throw new Error('分类不存在');
  return label;
}
console.log(resolveLabel(ids.datasetId, ids.labels[0])); // 靛蓝
```

- `datasetId` 绑定命名空间、分类、系列名称、各项数值和排列顺序。命名空间默认为空字符串。宿主可传入业务来源、面板、单位等信息，区分数值相同、口径不同的图。
- `labels[i]` 对应输入的第 i 个分类，`series[i]` 对应第 i 条系列。两者都按原名生成，重排不改变名称 ID。空格、大小写和 Unicode 写法均按原文区分。
- 分类与系列分别用 `L` 和 `S` 开头，通常接六位数字。同一组中出现短 ID 冲突时，按原名排序追加序号。筛掉冲突项后，其他成员的后缀可能变化。每次都应使用当前数据集提供的字典。
- 输入沿用[系列校验规则](#按分类计算)，且至少需要一条系列。函数不改写输入，不保留数据，也不会分配图号。

这些标识用于发现引用错误，可能发生碰撞。数据权限、快照校验和操作范围仍由宿主负责。

## 挂载与更新视图

`mountView(host, adapter, initial)` 创建一个独立视图。`host` 是适配器需要的容器或其他资源，`initial` 包含数据、尺寸和主题。一个页面可以同时挂载多个实例。视图只处理绘制，图号、版本和可回放的事件仍由会话维护。

下面的浏览器示例把 [mini-chart](/packages/mini-chart) 的进度条接入 Runtime。可以先在文档外完成挂载，导出一份 SVG，再释放资源。

```ts
import { createMiniChart } from '@weiliang0121/rendx-mini-chart';
import { mountView } from '@weiliang0121/rendx-runtime';
import type { ViewAdapter, ViewConfig } from '@weiliang0121/rendx-runtime';

function progress({ data, theme }: ViewConfig<number>) {
  return { type: 'progress' as const, value: data, fill: theme === 'dark' ? '#49d2bd' : '#087c6e' };
}

const adapter: ViewAdapter<HTMLElement, number> = (host, initial, onDispose) => {
  const chart = createMiniChart(initial.size, progress(initial));
  onDispose(() => chart.dispose());
  host.append(chart.el);
  return {
    update(next, previous, patch) {
      if ('data' in patch || next.theme !== previous.theme) chart.update(progress(next));
      if (next.size !== previous.size) chart.resize(next.size);
    },
    exportSVG: () => new XMLSerializer().serializeToString(chart.el),
  };
};

const host = document.createElement('div');
const view = mountView(host, adapter, { data: 0.5, theme: 'light', size: { width: 160, height: 12 } });
try {
  view.update({ data: 0.61, theme: 'dark' });
  view.update({ size: { width: 220, height: 12 } });
  console.log(view.current.data, view.exportSVG());
} finally {
  view.dispose();
}
```

### 更新与释放规则

| 接口                 | 行为                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `view.current`       | 最近一次成功的配置。Runtime 复制并冻结配置外层与尺寸，`data` 和 `theme` 按引用传递。                                                            |
| `view.update(patch)` | 按字段替换，一次调用至多绘制一次。省略或为 `undefined` 的字段保留原值。只传相同尺寸或相同主题会跳过绘制。显式传入数据即使引用未变也会重新绘制。 |
| `view.exportSVG()`   | 返回适配器生成的 SVG 字符串。是否包含选区、注释等内容由适配器决定。                                                                             |
| `view.dispose()`     | 先调用适配器返回的可选 `dispose()`，再按登记的逆序执行所有清理函数。重复调用安全。`view.disposed` 为 `true` 后更新或导出会抛错。                |

宽高必须是有限正数。宿主负责测量容器、监听主题变化并提交更新。`ViewTheme` 默认为 `'light' | 'dark'`。要使用自定义色板，可在 `ViewAdapter<Host, Data, Theme>` 的第三个类型参数中声明主题类型。

适配器的挂载、更新和导出都同步执行，不能在操作中重入同一视图。资源创建后就用 `onDispose()` 登记清理函数，后续挂载失败也会执行。更新抛错时 `current` 保持原值。适配器如果需要保留旧画面，可以先在文档外完成新图，成功后再替换。

Runtime 不依赖 DOM，也不打包具体渲染器。[多视图联动](/playground#多视图联动)里的图表、迷你图、流程图和自定义场景适配器随 Playground 提供。异步加载模块、丢弃迟到的结果和验证输入由宿主负责。
