# 画一张月销量柱状图

用三行数据比较一月至三月的销量。横轴是月份，纵轴是销量。二月卖出 18 件，柱子最高。

```bash
npm install @weiliang0121/rendx-engine @weiliang0121/rendx-chart-plugin
```

在页面中添加图表容器。

```html
<div id="chart"></div>
```

把下面的代码放进浏览器项目的 TypeScript 入口，在容器加载后运行。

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

## 更新数据

在同一模块末尾加上这两行。四月的销量是 21 件，新增的第四根柱子会比二月的更高。

```ts
chart.setData([...data, { month: '四月', sales: 21 }]).render();
app.render();
```

`key: 'month'` 用月份标识每一行，调整行序时也能复用同一个月的柱子。`chart.render()` 重新计算标度和图形，`app.render()` 同步重绘有变化的图层。组件卸载时调用 `app.dispose()`。

## 调整字段和图形

- 换用自己的数据时，`key` 选每行唯一的字段，`channels.x` 选类别字段，`channels.y` 选数值字段。
- `plot` 指定绘图区，单位和 `App` 的宽高一致。左侧和底部留给 `guides` 中的两条轴，网格线按纵轴刻度绘制。
- 把 `mark` 从 `'bar'` 改为 `'line'` 即可画折线。柱状图的销量轴自动包含零点。要让折线图也包含零点，用 `y: { field: 'sales', baseline: 0 }`。

## 下一步

- [图表配置](./configuration)介绍组合图、分面、窗口和交互。
- [Agent 接入与导出](./agent-harness)介绍如何校验 JSON 请求、绑定数据集和导出 SVG。
- [图表示例](/playground#图表示例)可以在线修改配置、查看结果。
