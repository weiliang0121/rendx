---
next:
  text: 图表架构
  link: /chart/architecture
---

# 图表快速开始

本页从三行数据绘制一张柱状图。需要了解如何挂载画布时，可先读[引擎快速开始](/guide/getting-started)。

## 安装

```bash
npm install @weiliang0121/rendx-engine @weiliang0121/rendx-chart-plugin
```

在页面中添加 `<div id="chart"></div>`，然后在入口模块中运行：

```ts
import { App } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

const data = [
  { month: '一月', sales: 12 },
  { month: '二月', sales: 18 },
  { month: '三月', sales: 15 },
];
const plot = { x: 52, y: 20, width: 400, height: 220 };
const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('chart')!);

const chart = chartPlugin({
  data,
  key: (row) => row.month,
  channels: {
    x: { field: 'month', type: 'ordinal', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.2 }) },
    y: { field: 'sales', type: 'continuous', baseline: 0, scale: (domain, plot) => linearScale({ domain: domainRange(domain), range: [plot.height, 0] }) },
  },
  coord: cartesian(plot),
  markType: 'bar',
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

1. `key` 用月份标识数据行，同一月份更新数值时可以复用节点。
2. `channels` 将月份映射到类别轴，将销量映射到连续轴。`baseline: 0` 把零点纳入 y 轴自动聚合的域。
3. 标度工厂接收聚合后的域和绘图区。`bandScale` 提供柱宽，y 轴的 `[plot.height, 0]` 让数值向上生长。
4. `cartesian(plot)` 把绘图区内的位置平移到画布坐标。`markType` 选择柱形，`guides` 添加网格与坐标轴。

## 更新数据

沿用同一个图表实例。

```ts
chart.setData([...data, { month: '四月', sales: 21 }]).render();
app.render();
```

`chart.render()` 重新求值标度和图形，`app.render()` 同步绘制脏层。为图表配置过渡后，挂载的引擎通过帧回调继续推进动画。

## 下一步

- [图表配置](./configuration)介绍组合图、分面、窗口和交互。
- [图表架构](./architecture)说明行身份、节点复用、图层和渲染契约。
- [图表示例](/playground#图表示例)展示更多配置及其渲染结果。
