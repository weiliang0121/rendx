<script setup>
import MiniChartGallery from '../.vitepress/theme/MiniChartGallery.vue';
</script>

# rendx-mini-chart

在表格单元格和指标卡片中展示趋势、分布和进度。每张小图使用一张 SVG，宿主负责挂载、更新和回收。

## 安装

```bash
npm install @weiliang0121/rendx-mini-chart
```

## 创建行内图

给表格里已有的单元格设置 `id="status-cell"`，并在浏览器入口中创建实例。传给 `createMiniChart()` 的宽高以像素计。

```ts
import { createMiniChart } from '@weiliang0121/rendx-mini-chart';

const chart = createMiniChart({ width: 120, height: 8 }, { type: 'progress', value: 42, max: 100, label: '完成 42%' });

document.querySelector('#status-cell')!.append(chart.el);
chart.update({ type: 'progress', value: 68, max: 100, label: '完成 68%' });
chart.resize({ width: 96, height: 8 });
```

`update()` 接收一份完整的图型配置，可以更新数据或切换 `type`。虚拟表格复用一行时，可以继续使用当前实例。宿主回收这行时调用 `dispose()`，它会移除 SVG。传入 `label` 为图形提供无障碍名称。若同一个单元格已有等效文字，可省略 `label`，将图形标记为装饰内容。

## 图型与输入

| `type`     | 数据字段                                                         | 常用选项                                                             |
| ---------- | ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| `progress` | `value`，默认 `max: 1`                                           | `fill`、`track`、`radius`                                            |
| `segments` | `segments`，每段包含 `value` 和可选 `fill`                       | `gap`、`track`、`radius`                                             |
| `line`     | `values`，等距采样序列                                           | `domain`、`stroke`、`strokeWidth`                                    |
| `bar`      | `values`，等宽柱位                                               | `domain`、`baseline`、`gap`、`fill`、`negativeFill`                  |
| `area`     | `values`，等距采样序列                                           | `domain`、`baseline`、`fill`、`fillOpacity`、`stroke`、`strokeWidth` |
| `box`      | `summary`，包括 `min`、`q1`、`q2`、`q3`、`max` 及可选 `outliers` | `domain`、`fill`、`stroke`、`strokeWidth`                            |
| `qr`       | `modules`，由二维码编码器提供的方阵，元素为布尔值或 0 / 1        | `quietZone`、`fill`、`background`                                    |

进度条将值限制在 `[0, max]`。分段条将可用宽度按各段的正权重分配，`gap` 以像素计。箱线图可直接接收图表包的 `boxStats()` 返回值。多行比较时可以共用 `domain: [low, high]`。值域须包含五数概括，落在指定域外的异常点会被省略。

二维码默认在四周保留四个模块的空白，居中绘制在可用正方形内。黑色模块合并到一条 SVG 路径。改变尺寸时沿用路径，并更新整体平移和比例。

## 绘制和比较无轴小图

切换第三期的缺失状态，观察折线和面积如何断开、柱状图如何保留空位。三张图使用同一值域 `[-6, 6]`，切换时仅调用各实例的 `update()`。

<ClientOnly>
  <MiniChartGallery />
</ClientOnly>

折线适合看趋势，柱状图适合比较逐期数值，面积图突出数值与基线之间的距离。下面的代码把同一组样本分别挂载到 `#trend-cell`、`#bar-cell` 和 `#area-cell`。

```ts
import { createMiniChart } from '@weiliang0121/rendx-mini-chart';

const size = { width: 104, height: 24 };
const series = { values: [2, 5, null, -3, 4, 6], domain: [-6, 6] as const };

const trend = createMiniChart(size, { ...series, type: 'line', stroke: '#287269', label: '近六期净变动趋势' });
const columns = createMiniChart(size, { ...series, type: 'bar', fill: '#287269', negativeFill: '#a75149', label: '近六期净变动' });
const area = createMiniChart(size, { ...series, type: 'area', stroke: '#4b62a6', baseline: 0, label: '近六期净变动距零值的幅度' });

document.querySelector('#trend-cell')!.append(trend.el);
document.querySelector('#bar-cell')!.append(columns.el);
document.querySelector('#area-cell')!.append(area.el);
```

- 样本按数组位置等距排列。`null`、`undefined` 和非有限值会中断折线与面积，柱状图保留对应空位。孤立样本用描边画成圆点。空序列绘制为空。
- 折线默认以有限样本的最小值和最大值定标，常量序列画在中线上。柱状图和面积图将 `baseline` 纳入自动值域，默认基线为 0。
- 跨行比较可给每张同尺寸的小图传入相同的 `domain: [min, max]`。两端须为递增的有限值，域外样本和基线会截到最近端点。
- 描边宽度和柱间距使用像素。柱子过密时自动缩小间距。面积图默认使用描边颜色填充，透明度为 `0.22`，可用 `strokeWidth: 0` 隐藏轮廓。

## 选择绘制入口

`mini-chart` 复用 `SvgRenderer`，宿主传入像素尺寸和已准备好的数据。有坐标轴、图例、刷选或多层组合需求时，可使用[图表插件](/chart/getting-started)。
