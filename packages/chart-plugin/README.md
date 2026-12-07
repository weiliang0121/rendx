# @weiliang0121/rendx-chart-plugin

图表层：数据 → 标度 → 坐标系 → mark。8 种内置 mark、4 种 guide，直角与极坐标，过渡、分面、窗口、逻辑命中。

## 安装

```bash
npm install @weiliang0121/rendx-chart-plugin
```

## 用法

```typescript
import {App} from '@weiliang0121/rendx-engine';
import {barMark, bandScale, cartesian, chartPlugin, linearScale} from '@weiliang0121/rendx-chart-plugin';

const app = new App({width: 480, height: 320});
app.mount(document.getElementById('container')!);

const chart = chartPlugin({
  data: [{month: '一月', value: 12}],
  encoding: {x: 'month', y: 'value'},
  scales: {
    x: bandScale({domain: ['一月'], range: [0, 300]}),
    y: linearScale({domain: [0, 20], range: [100, 0]}),
  },
  coord: cartesian({x: 20, y: 10, width: 300, height: 100}),
  marks: [barMark], // barMark 已经是可用的 mark 实例；要改样式用 createBarMark({...})
});

app.use(chart);
```

## 导出

CHART_LAYERS、ChartPlugin、DEFAULT_BOX_CHANNELS、DEFAULT_ERROR_CHANNELS、DEFAULT_MARK_COLOR、DEFAULT_OUTLINE_COLOR、DEFAULT_VIOLIN_CHANNELS、Join、SERIES_PALETTE、UNIT_DURATION、arcMark、areaMark、areaSegments、axisSize、bandScale、barMark、baselineOf、boxDomain、boxMark、boxStats、boxValueChannels、brushBox、brushSelection、buildAxis、buildCustom、buildGrid、buildGuides、buildLegend、builtinMarks、cartesian、channelDomain、channelType、channelValue、chartPlugin、containsPoint、continuousScale、createArcMark、createAreaMark、createBarMark、createBoxMark、createErrorMark、createLineMark、createPointMark、createViolinMark、declareTextSize、declareTextWidth、defaultMaxLabels、defaultSeries、defaultTooltipLines、domainKeys、domainRange、errorMark、errorStats、estimateTextWidth、formatNumber、formatSI、formatTime、getPalette、groupBox、groupError 等 102 个

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/chart/architecture.html>
- 包级 API 与架构说明：[`packages/chart-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/chart-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/chart-plugin>

## License

MIT © wei.liang
