---
next:
  text: 图表配置
  link: /chart/configuration
---

# 图表快速开始

本页从三行数据绘制一张柱状图。需要了解如何挂载画布时，可先读[引擎快速开始](/guide/getting-started)。

## 安装

```bash
npm install @weiliang0121/rendx-engine @weiliang0121/rendx-chart-plugin
```

## 绘制柱状图

在页面中添加 `<div id="chart"></div>`。在入口模块中，用 `chartFromSpec()` 指定数据、绘图区和字段。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const data = [
  { month: '一月', sales: 12 },
  { month: '二月', sales: 18 },
  { month: '三月', sales: 15 },
];
const plot = { x: 52, y: 20, width: 400, height: 220 };
const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('chart')!);

const chart = chartFromSpec({
  data,
  plot,
  key: 'month',
  mark: 'bar',
  channels: { x: 'month', y: 'sales' },
  guides: [
    { type: 'grid', axis: 'y' },
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
});
app.use(chart);
app.render();
```

## 理解配置

1. `plot` 划出柱子所在的矩形，左侧和下方的空白留给坐标轴。这里的尺寸使用逻辑像素，和 App 的宽高单位一致。
2. `channels` 把月份放在横轴，把销量放在纵轴。`bar` 按月份分配柱宽，销量轴自动包含零点。`guides` 画出网格和两条轴。
3. `key` 用月份标识数据行。即使行顺序变化，同一个月也能复用原来的柱子。

把 `mark` 改成 `'line'` 就能画折线。需要让折线也从零开始读数时，把 `y` 写成 `{ field: 'sales', baseline: 0 }`。

## 更新数据

沿用同一个图表实例，传入新数组以更新数据和标度缓存。

```ts
chart.setData([...data, { month: '四月', sales: 21 }]).render();
app.render();
```

`chart.render()` 重新求值标度和图形，`app.render()` 同步绘制脏层。为图表配置过渡后，挂载的引擎通过帧回调继续推进动画。

## 下一步

- [图表配置](./configuration)介绍组合图、分面、窗口和交互。
- [在 Agent Harness 中绘图](./agent-harness)介绍数据集引用、自动布局、JSON 校验、键盘浏览、主题和图片导出。
- [图表架构](./architecture)说明行身份、节点复用、图层和渲染契约。
- [图表示例](/playground#图表示例)展示更多配置及其渲染结果。
