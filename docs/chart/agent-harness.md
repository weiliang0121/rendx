<script setup>
import ChartHarness from '../.vitepress/theme/ChartHarness.vue';
</script>

# 在 Agent Harness 中绘图

让 Agent 返回一份 `ChartSpec`，由宿主校验并决定展示方式。报告和对话消息可以直接嵌入 SVG，需要悬停、刷选或持续更新时，再把图表装进页面的 `App`。

<ClientOnly>
  <ChartHarness />
</ClientOnly>

展开「编辑 JSON」修改数值或字段名。上方的预览和两种下载格式使用同一份声明。示例默认跟随页面配色，写入 `theme` 后以 JSON 中的主题为准。

## 约定工具输入

从 `@weiliang0121/rendx-chart-plugin` 导入 `chartSpecSchema`，作为宿主绘图工具的输入约束。它使用 JSON Schema 2020-12，包含 `$defs`、`$ref` 和 `anyOf`。如果宿主只接受部分关键字，可以对外提供更小的字段集合，接收结果后仍由解析器检查。

下例给出一份工具调用参数。把字段名写进 `channels`，只发送作图需要的行和列。

```json
{
  "data": [
    { "month": "一月", "sales": 12 },
    { "month": "二月", "sales": 18 },
    { "month": "三月", "sales": 15 }
  ],
  "key": "month",
  "plot": { "x": 44, "y": 24, "width": 392, "height": 210 },
  "channels": { "x": "month", "y": "sales" },
  "mark": "bar",
  "guides": [{ "type": "grid" }, { "type": "axis", "axis": "x" }, { "type": "axis", "axis": "y" }]
}
```

## 校验并生成 SVG

`safeParseChartSpec()` 接收 JSON 文本或已解析的对象。成功时返回独立的配置副本，失败时返回错误路径和原因。下例可在 Node.js 中运行，无需挂载画布。

```ts
import { chartSpecSchema, renderChartSVG, safeParseChartSpec } from '@weiliang0121/rendx-chart-plugin';

export const salesChartTool = {
  name: 'draw_sales_chart',
  inputSchema: chartSpecSchema,
  run(input: unknown) {
    const result = safeParseChartSpec(input);
    if (!result.success) return { ok: false, error: result.error };

    const svg = renderChartSVG(result.data, { title: '月度销量', description: '按月份比较销量' });
    return { ok: true, mimeType: 'image/svg+xml', content: svg };
  },
};
```

例如，`channels.y` 误写成不存在的字段会返回 `channels.y`，重复的月份键会指出具体的 `data[i].month`。宿主可以把错误反馈给 Agent 重新生成。已有异常处理时，直接用 `parseChartSpec(input)` 取得声明，失败时会抛出异常。

- **输入范围**　JSON 入口支持[声明式图表配置](./configuration)中的内置图形、标度和辅助元素。行必须是对象，日期使用毫秒时间戳。允许缺值和空数据，指定行键时必须唯一。
- **运行时检查**　解析器会检查引用的字段、子层、标度和分面，并拒绝函数、访问器、非有限数字和保留键。单独校验 Schema 无法检查数据中的字段引用。
- **资源限制**　按产品需要限制输入大小、数据行数、面板数和导出尺寸。结构校验不代替宿主的资源预算。把 SVG 作为图片显示即可，保留原始声明用于下次更新。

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

显式指定的图形、轴线或标签样式优先于主题。默认系列色来自[灰阶色卡](./palette)。组合图按子层顺序取色，扇区按原始行序取色。折线和面积图在同一子层按系列首次绘制顺序分色，换序或平移窗口时保留系列的颜色。超出色表长度后会复用颜色。

交互图只填充自己的 `plot`。在深色页面上，绘图区以外的轴标签和图例需要宿主提供相配的底色。静态图默认将主题背景铺满整个导出画布。

## 导出图片

| 入口                                  | 返回值                                           | 环境            |
| ------------------------------------- | ------------------------------------------------ | --------------- |
| `renderChartSVG(spec, options)`       | 独立 SVG 字符串，可指定 `title` 与 `description` | Node.js、浏览器 |
| `renderChartCanvas(spec, options)`    | 合成后的 `HTMLCanvasElement`                     | 浏览器          |
| `await renderChartPNG(spec, options)` | MIME 类型为 `image/png` 的 `Blob`                | 浏览器          |

三种入口都绘制最终状态，跳过动画、悬停提示和刷选框。它们根据传入的声明创建临时图表，不会更改页面上的实例。要导出交互后的结果，请把当前数据、窗口和标度域写回声明。

- `width`、`height` 指定整张画布的逻辑尺寸，`plot` 仍按原尺寸绘制。位图像素比跟随浏览器。
- 省略尺寸时，默认按 `plot` 和轴带推算。未指定 `plot.x`、`plot.y` 时会为轴预留空间。长标签和外置图例建议显式指定位置与尺寸。
- `background` 覆盖整张图片的背景，传 `null` 导出透明背景。

## 在同一 App 中安装多张图

为每张图指定唯一的 `id` 和独立的 `plot`。下面的两个图表使用相同数据，左侧是销量柱形，右侧是变化趋势。调用 `removeSales()` 后，趋势图仍可独立操作。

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
