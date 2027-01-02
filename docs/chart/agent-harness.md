<script setup>
import ChartHarness from '../.vitepress/theme/ChartHarness.vue';
</script>

# 在 Agent Harness 中绘图

让 Agent 指定数据集、字段和图形。宿主提供数据和可用尺寸，解析出一份 `ChartSpec`，用于交互预览或图片导出。需要在 Agent 仍在生成数据时显示图表，可以[按行接收流式消息](./streaming)。

一段对话中有多张图时，可以用 [Rendx Runtime](/packages/runtime) 管理图号与版本。收到回复后先检查目标是否仍可更新，再把通过校验的请求交给图表插件。

下面的「每周订单」和「订单转化率」引用同一份 `weekly` 数据。「访问来源」把三行数据直接写进请求。「分渠道销售额」先[汇总并堆叠销售记录](./transforms)，再按产品绘制柱形。前两个示例支持指针悬停和[键盘浏览](#键盘浏览和图表摘要)。可以编辑 JSON 或调整窗口宽度，观察刻度与图例如何变化。下载的图片使用当前预览的尺寸和主题。

<ClientOnly>
  <ChartHarness />
</ClientOnly>

如果只允许模型从已有结果表中选择横轴和指标，可使用 [Runtime 字段绑定](/packages/runtime#绑定结果表字段)。宿主保留原表、校验版本和单位，再用返回的系列构造图表。需要突出一个系列或一个已有数据点时，可参考 Playground 的[标注规则](/agent/runtime#突出系列和标注数据点)。需要说明两个值之间的差异时，可参考[基准与比较值](/agent/runtime#从两处标注解释变化)。标出时间区间或绘制本地目标线的做法见[分步读图](/agent/runtime#如何选择标注区间)。让读者对照原值和差额时，见[多图回答](/agent/runtime#从一份结果表生成两张图)。需要根据问题决定画几张图时，见[按需回答](/agent/runtime#按问题选择回答方式)。若要直接描述通道、图层、标度或分面，继续使用本页的 `ChartRequest`。其中 `data.dataset` 引用宿主提供的行集合，读取范围取决于宿主的 `datasets` 映射。

## 约定工具输入

`chartRequestSchema` 使用 JSON Schema 2020-12，含 `$defs`、`$ref` 和 `anyOf`。工具支持完整约束时可以直接使用它。若使用 OpenAI 严格工具模式，建议先定义[较小的工具参数](/agent/runtime#模型看到什么)，由宿主构造请求，再用 Rendx 解析器校验。

例如，宿主告诉 Agent，`monthly` 有 `month` 和 `sales` 两个字段。Agent 就可以用下面的 `ChartRequest` 比较月销量，无需重复发送数据行或计算轴的位置。

```json
{
  "data": { "dataset": "monthly" },
  "key": "month",
  "plot": "auto",
  "channels": { "x": "month", "y": "sales" },
  "mark": "bar",
  "guides": [
    { "type": "grid", "axis": "y" },
    { "type": "axis", "axis": "x" },
    { "type": "axis", "axis": "y", "tick": { "format": { "type": "number", "thousands": true } } }
  ],
  "tooltip": { "width": 120, "lineHeight": 18 }
}
```

也可以把 `data` 写成 JSON 对象数组。行中的日期使用 Unix 毫秒时间戳，缺值用 `null`，指定 `key` 时每行的键必须唯一。图形和标度沿用[图表配置](./configuration)。已知数据行和绘图区时，可以使用 `chartSpecSchema`、`parseChartSpec()` 和 `safeParseChartSpec()`。

## 在宿主中解析和绘制

下面的工具可在 Node.js 中运行。`datasets` 只列出本次调用允许读取的数据集，解析器按名称从映射中取值。请求不能指定网络地址或文件路径来加载数据。

```ts
import { chartRequestSchema, prepareChartDataset, renderChartSVG, safeParseChartRequest } from '@weiliang0121/rendx-chart-plugin';

const monthly = prepareChartDataset([
  { month: '一月', sales: 1200 },
  { month: '二月', sales: 1800 },
  { month: '三月', sales: 1500 },
]);
const datasets = new Map([['monthly', monthly]]);

export const salesChartTool = {
  name: 'draw_sales_chart',
  inputSchema: chartRequestSchema,
  run(input: unknown) {
    const result = safeParseChartRequest(input, { datasets, size: { width: 480, height: 260 } });
    if (!result.success) return { ok: false, error: result.error };

    const { spec, size } = result.data;
    const svg = renderChartSVG(spec, { ...size, title: '月度销量', description: '按月份比较销量' });
    return { ok: true, mimeType: 'image/svg+xml', content: svg };
  },
};
```

`datasets` 可以直接放普通数组，解析器每次都会校验并复制数据。多张图使用同一批行时，`prepareChartDataset(rows)` 可提前校验、复制并深度冻结一份快照。通过 `{ dataset: "monthly" }` 引用时，各图复用快照，仍分别校验字段、行键和标度。将快照直接作为内联 `data` 传入时，解析器仍会复制。原数组改变后，需要用新快照替换映射中的值。三种输入方式的成本见[绘图请求与数据集复用](/benchmarks#绘图请求与数据集复用)。

### 把错误返回给 Agent

`safeParseChartRequest()` 接收 JSON 文本或对象，失败时返回 `error.path` 和 `error.message`。宿主已有异常处理时，也可以用 `parseChartRequest()` 直接取得 `{ spec, size, diagnostics }`。只有自动排版调整了标签或图例，或检测到标签可能重叠时，结果中才会有 `diagnostics`。

| 问题                       | 错误路径                           | 处理方式                       |
| -------------------------- | ---------------------------------- | ------------------------------ |
| 数据集不存在               | `data.dataset`                     | 检查本次调用可用的名称         |
| 第一步汇总的字段不存在     | `transform[0].sum`                 | 检查数据集中的列名             |
| 销量字段写错               | `channels.y` 或 `channels.y.field` | 改用变换后还存在的列名         |
| 第二行的月份键重复         | `data[1].month`                    | 检查行键或源数据               |
| 未配置分面或找不到指定面板 | `tooltip.hit.panel`                | 核对面板标识或省略限制         |
| 数值格式精度无效           | `guides[2].tick.format.precision`  | 改为 0 到 20 的整数            |
| 画布容不下轴标签           | `size.width` 或 `size.height`      | 由宿主增加可用尺寸，或精简标签 |

`tooltip.hit.panel` 限定悬停提示和键盘浏览的面板，要求声明 `facet`。解析器从完整数据集检查面板标识，允许引用当前窗口外的面板。数据为空时可先指定面板，稍后再加载数据。运行时调用 `setData()` 不会重新执行 JSON 校验。

JSON 入口拒绝函数、访问器、非有限数字和保留键。Schema 只能约束结构，运行时解析器还会检查字段、子层和分面。宿主应按产品需求限制输入大小、数据行数、变换步骤数、面板数和导出尺寸。

## 更新已有图表

用户看完图后说「周三多了 40 单，再把柱图改成折线图」。宿主可以为这张图保留一个 `ChartSession`，给 Agent 提供第二个工具 `update_chart`。每次调用只发送要改的字段。先在 [Playground 试着更正订单、补录和切换图形](/playground#请求更新)。

以下示例在浏览器中运行，页面需要一个 `<div id="chart"></div>`。宿主按顺序处理同一张图的请求，整个过程只安装一次图表插件。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { chartPatchSchema, createChartSession, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

const size = { width: 480, height: 240 };
const session = createChartSession(
  {
    data: [
      { day: '周一', orders: 90 },
      { day: '周二', orders: 120 },
      { day: '周三', orders: 80 },
    ],
    key: 'day',
    channels: { x: 'day', y: 'orders' },
    mark: 'bar',
    guides: [
      { type: 'axis', axis: 'x' },
      { type: 'axis', axis: 'y' },
    ],
  },
  { size },
);
const app = new App(size).mount(document.getElementById('chart')!);
app.use(session.chart).render();

export const updateChartTool = {
  name: 'update_chart',
  inputSchema: chartPatchSchema,
  run(input: unknown) {
    const result = session.safeUpdate(input);
    if (!result.success) return result;
    app.render();
    const { spec, size } = result.data;
    return { success: true, svg: renderChartSVG(spec, size) };
  },
};

updateChartTool.run({ upsert: [{ day: '周三', orders: 120 }] });
updateChartTool.run({ mark: 'line' });
```

`upsert` 传修改后的值。上例把周三从 80 改为 120，重复提交仍是 120。`safeUpdate()` 和 `update()` 都接受对象或 JSON 文本。若输入无效，前者返回 `error.path` 和 `error.message`，后者抛出异常。两者都保留上一次成功的声明和图表。

| 修改目标           | 写法与约束                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 更正、追加或删除行 | `upsert` 按 `key` 浅合并已有行，按输入顺序追加新行。`remove: ['周二']` 删除已有行。仅适用于内联数据，变换前的行键也要唯一。同一批中每个键只能出现一次。                    |
| 替换所有数据       | `data` 接受行数组或 `{ dataset: 'monthly' }`，不能和行编辑一起提交。刷新命名数据集用 `session.update({}, { datasets })`。                                                  |
| 修改图形和通道     | `mark` 和 `children` 选择其一，切换时自动移除另一项。`channels` 需要传完整通道表。                                                                                         |
| 修改布局与外观     | `plot`、`transform`、`guides`、`theme`、`coord`、`facet`、`series`、`window`、`clip` 都整体替换。可选字段传 `null` 可移除原设置，例如 `{ theme: null, transform: null }`。 |
| 调整尺寸           | 调用 `session.update({}, { size })`，再调用 `app.resize(size.width, size.height)` 和 `app.render()`。使用自动布局时，轴和图例会重新排版。                                  |

`session.request` 保留变换前的原始声明，`session.current` 提供本次预览和导出使用的结果。仅改图形、主题或尺寸时复用变换结果。行或变换有变化时重新执行整条变换，以便更新累计值、排名和聚合结果。交互中的悬停和刷选框不写入导出图。

数据变化后，键盘焦点尽量跟随原行键，指针按当前位置重新命中。已完成的刷选按面板内相对位置重算选中行。仅调整通道或标度对象的属性顺序会保留刷选。分面消失、分面字段、坐标系、主图形或刷选轴通道改变时会清除原选框。重新排列刷选轴的显式分类域也属于通道变化。

如果用户问「选中这几天按渠道拆开看呢」，先从 `chart.brushSelection.keys` 和 `chart.rowOf(key)` 取得选中的日期并去重。拆分后每个日期可能对应多个行键，横轴范围也可能改变。宿主应按日期恢复选择，具体步骤见[订单示例](/agent/runtime#选区与数据)。

图表 `id`、行键 `key`、交互、无障碍和过渡等选项在创建时确定。需要改变这些设置时，先用 `app.unuse(session.chart)` 卸载原插件，再创建并安装新会话。页面销毁时调用 `app.dispose()`。

## 让预览和导出共用布局

把解析结果中的 `spec` 交给 `chartFromSpec()`，用 `size` 同时设置 App 和导出画布。下面的浏览器示例接收上一步解析成功的结果。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { chartFromSpec, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';
import type { ResolvedChartRequest } from '@weiliang0121/rendx-chart-plugin';

export function showChart(container: HTMLElement, { spec, size }: ResolvedChartRequest) {
  const app = new App({ ...size, lazyLayers: true });
  app.mount(container);
  app.use(chartFromSpec(spec)).render();
  return { svg: renderChartSVG(spec, size), dispose: () => app.dispose() };
}
```

- **自动布局**　省略 `plot` 或写 `"auto"`。`size` 是整张画布的逻辑像素尺寸，默认与 App 一致，为 800 × 600。布局只为声明过的轴、标题和图例留位，并按格式化后的标签估算间距。分面间距作为最小值。长类别名挤在一起时，横轴会尝试斜排，有需要时再减少标签。图例会按可用宽高调整列数与位置。
- **响应尺寸变化**　同一请求需要反复排版时，使用下方的 `prepareChartRequest()`。已有可信的内联数据和类型化配置时，可直接调用 `fitChartSpec(declaration, size)`。传入不含 `plot` 的原始声明，返回带绘图区和调整后 guide 的 `ChartSpec`。单独调用 `app.resize()` 或 `chart.setData()` 不会重新估算留白。
- **固定布局**　显式提供 `plot.width` 和 `plot.height` 可以固定绘图区。省略 `x` 或 `y` 时按静态导出的轴带规则补齐位置。未提供 `size` 时按绘图区和留白推算画布尺寸。指定了 `size` 时由宿主保证绘图区在画布内。
- **标签和提示**　轴与默认悬停提示共用声明的[数值格式](./configuration#数值轴标签)或 UTC 时间格式。自动布局在浏览器和 Node.js 中都按字符与字号估算宽度。特殊字体可能需要更多空间。显式设置刻度值、数量、间隔或标签密度时优先沿用这些设置，标签过密时可调整 `tick.maxLabels` 或 `label.rotate`。

### 在容器尺寸变化时重新排版

宿主可以用 `ResizeObserver` 观察容器。收到新尺寸时，从已准备的请求调用 `layout(size)`，再用结果更新预览或导出。一次请求只复制和变换一次数据，宽屏可以恢复窄屏省略的刻度。可运行的完整示例见[按月比较各地区的销售额](./transforms#按月比较各地区的销售额)。

- `prepareChartRequest(input, { datasets })` 读取请求并保存只读快照。请求格式错误、找不到数据集或无法执行变换时，这一步会抛错。更换数据集内容、主题或变换时重新准备请求。
- `prepared.layout(size)` 依据结果行校验字段、行键和面板，并按当前画布排版。字段引用无效或画布太小时，这一步也会抛错。需要向调用者返回错误时，应覆盖这两个步骤。
- `diagnostics` 中每项包含 `code`、`path` 和 `message`。例如 `axis-labels-rotated` 表示已经斜排，`axis-labels-overlap` 表示仍有重叠风险。宿主可按 `code` 显示本地化提示，按 `path` 指向请求中对应的配置。导出时直接使用 `spec` 与 `size`。

## 键盘浏览和图表摘要

在 `ChartRequest`、`ChartSpec` 或 `chartPlugin()` 的选项中加入 `accessibility`。用 `label` 说明图表主题，`description` 可以概括趋势、单位或用户需要关注的变化。`setData()` 不会改写摘要。摘要包含具体数值时，请随新数据更新声明并重新创建图表实例。

```json
{
  "accessibility": {
    "label": "月度销量",
    "description": "二月销量最高，为 1,800 件，三月回落至 1,500 件。",
    "keyboard": true
  }
}
```

只提供名称和摘要，或当前没有可浏览行时，图表向辅助技术提供图像语义。开启 `keyboard` 且有可浏览行时，图表提供一个可聚焦的列表。每张图只占一个 Tab 停靠点，按需显示当前行，焦点标记和读数不进入图片导出。

| 按键             | 操作                                         |
| ---------------- | -------------------------------------------- |
| Tab、Shift + Tab | 进入或离开当前图表                           |
| →、↓ / ←、↑      | 下一行 / 上一行                              |
| Home、End        | 第一行 / 最后一行                            |
| Esc              | 收起读数，焦点保留在图表中。按方向键再次显示 |

浏览顺序跟随面板及当前窗口的行序，跳过无法定位到绘图区内的行。同一类别的多行可以分别查看。读数使用轴上显式声明的数值或 UTC 时间格式，独立于宿主的 `tooltip.format` 回调。`chart.setData(rows).render()` 后仍存在的行会按稳定的 `key` 保留位置。键盘浏览使用目标布局，过渡期间读数对应新数据。启用后，图表在重新布局时为可浏览行建立索引，只有当前行有对应的选项元素。

键盘入口用于读取数据。刷选、修改数据等业务操作需要宿主提供相应控件。若需要逐列比较大量数据，可同时提供可排序的表格。省略 `accessibility` 时，图表插件不增加 DOM 元素。

## 指定主题

在声明中设置 `theme: 'light'` 或 `theme: 'dark'`。也可以基于预设替换颜色与字体。省略 `theme` 时沿用各图形的默认样式和透明背景。

```ts
import { resolveChartTheme } from '@weiliang0121/rendx-chart-plugin';

const theme = resolveChartTheme({
  base: 'dark',
  background: '#15181e',
  foreground: '#f8fafc',
  muted: '#a9b5c6',
  grid: '#303844',
  axis: '#697586',
  palette: ['#8ec5ff', '#63d5b6', '#efb66f'],
  fontFamily: 'system-ui, sans-serif',
});
```

显式指定的图形、轴线或标签样式优先于主题。默认系列色来自[灰阶色卡](./palette)。组合图按子层顺序取色，扇区按原始行序取色。折线和面积图在同一子层按系列首次绘制顺序分色，超出色表长度后会复用颜色。

在同一插件上调用 `chart.setData()` 或 `chart.setWindow()` 时，已有系列保留原来的颜色。会话更新和流式补丁会重新编译声明，类别首次出现的顺序改变时，自动分配的颜色也可能改变。要在多次更新或多张图中保持同一地区的颜色，请用 `theme.colorDomain` 和 `theme.palette` [固定类别颜色](./configuration#固定类别颜色)。

交互图只填充自己的 `plot`。在深色页面上，绘图区以外的轴标签和图例需要宿主提供相配的底色。静态图默认将主题背景铺满整个导出画布。

## 导出图片

| 入口                                  | 返回值                                           | 环境            |
| ------------------------------------- | ------------------------------------------------ | --------------- |
| `renderChartSVG(spec, options)`       | 独立 SVG 字符串，可指定 `title` 与 `description` | Node.js、浏览器 |
| `renderChartCanvas(spec, options)`    | 合成后的 `HTMLCanvasElement`                     | 浏览器          |
| `await renderChartPNG(spec, options)` | MIME 类型为 `image/png` 的 `Blob`                | 浏览器          |

`renderChartSVG()` 默认把 `accessibility.label` 和 `accessibility.description` 写入 `<title>` 和 `<desc>`。显式传入的 `title` 和 `description` 分别优先。将 SVG 或 PNG 放在 `<img>` 中时，同时填写 `alt`。

三种入口都绘制最终状态，跳过动画、悬停提示和刷选框。它们根据传入的声明创建临时图表，不会更改页面上的实例。要导出交互后的结果，请把当前数据、窗口和标度域写回声明。

- `width`、`height` 指定整张画布的逻辑尺寸，`plot` 仍按原尺寸绘制。位图像素比跟随浏览器。
- 省略尺寸时，默认按 `plot` 和轴带推算。未指定 `plot.x`、`plot.y` 时会为轴预留空间。长标签和外置图例建议显式指定位置与尺寸。
- `background` 覆盖整张图片的背景，传 `null` 导出透明背景。

## 在同一 App 中安装多张图

在页面添加 `<div id="charts"></div>`，为每张图指定唯一的 `id` 和独立的 `plot`。下面的两个图表使用相同数据，左侧是销量柱形，右侧是变化趋势。调用 `removeSales()` 后，趋势图仍可独立操作。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const app = new App({ width: 720, height: 240, lazyLayers: true });
app.mount(document.getElementById('charts')!);

const common = {
  data: [
    { month: '一月', sales: 12 },
    { month: '二月', sales: 18 },
    { month: '三月', sales: 15 },
  ],
  key: 'month',
  channels: { x: 'month', y: 'sales' },
  tooltip: { width: 120, lineHeight: 18 },
};
const sales = chartFromSpec({ ...common, id: 'sales', plot: { x: 32, y: 24, width: 300, height: 180 } });
const trend = chartFromSpec({ ...common, id: 'trend', plot: { x: 388, y: 24, width: 300, height: 180 }, mark: 'line' });
app.use(sales).use(trend);
app.render();

export function removeSales() {
  app.unuse(sales);
  app.render();
}
```

具名图表使用 `chart:<id>` 作为插件名，`id` 不能为空或包含空白、冒号。通过 `sales.layerNames.marks` 读取实际图层名。未指定 `id` 的图表继续使用 `chart` 和 `CHART_LAYERS`。每个实例独占五个逻辑层，数据更新、裁剪和交互相互独立。绘图区重叠时，最上方启用了交互的图表优先接收场景指针事件。

这里的 `lazyLayers` 属于 App 配置。未使用的图层没有对应的画布，例如首次显示提示时才创建交互层。遍历图层统计资源时先检查 `layer.hasRenderer`。如果交互延迟优先，可保留默认配置。静态导出内部会跳过空层。

同一种图按地区分格时，优先使用 `facet` 共享图层。生命周期不同的独立图表使用多个实例。更多细节见[插件协作与持久化](./boundaries)。
