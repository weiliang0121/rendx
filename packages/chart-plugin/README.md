# @weiliang0121/rendx-chart-plugin

从表格数据绘制柱形、折线、热力图等。用分组柱图并排比较类别，用瀑布图跟踪收支与余额。支持数据变换、自动布局、分面和多图交互，可在 Node.js 导出 SVG，在浏览器导出 SVG 或 PNG。

## 安装

```bash
npm install @weiliang0121/rendx-chart-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('container')!);

const chart = chartFromSpec({
  data: [
    { month: '一月', sales: 12 },
    { month: '二月', sales: 18 },
    { month: '三月', sales: 15 },
  ],
  plot: { x: 52, y: 20, width: 400, height: 220 },
  key: 'month',
  mark: 'bar',
  channels: { x: 'month', y: 'sales' },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
});

app.use(chart);
app.render();
```

在宿主中接收 JSON 绘图请求时，用 `safeParseChartRequest()` 校验数据集、字段和尺寸。同一请求需要多种尺寸时，用 `prepareChartRequest()` 处理一次数据，再调用 `layout(size)` 分别排版。结果可交给 `chartFromSpec()` 或 `renderChartSVG()`。要在同一张图上改数据、图形或主题，用 `createChartSession()` 创建会话，调用 `session.safeUpdate()` 校验并应用更改。用 `createChartStream()` 接收分块到达的 NDJSON，按行创建和更新图表。

## 参考

`chartFromSpec`、`chartPlugin`、`safeParseChartRequest`、`prepareChartDataset`、`prepareChartRequest`、`createChartSession`、`chartPatchSchema`、`createChartStream`、`chartStreamEventSchema`、`applyChartTransforms`、`renderChartSVG`、`renderChartPNG`

- [使用文档](https://weiliang0121.github.io/rendx/chart/getting-started.html)
- [配置与组合](https://weiliang0121.github.io/rendx/chart/configuration.html)
- [数据变换](https://weiliang0121.github.io/rendx/chart/transforms.html)
- [Agent 接入与导出](https://weiliang0121.github.io/rendx/chart/agent-harness.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/chart-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/chart-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/chart-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
