# @weiliang0121/rendx-chart-plugin

将结构化数据映射为 Rendx 图表，支持标度、坐标系、标记、轴、分面与交互。

## 安装

```bash
npm install @weiliang0121/rendx-chart-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, linearScale } from '@weiliang0121/rendx-chart-plugin';

const app = new App({ width: 480, height: 320 });
app.mount(document.getElementById('container')!);

const chart = chartPlugin({
  data: [{ month: '一月', value: 12 }],
  channels: {
    x: { field: 'month', scale: bandScale({ domain: ['一月'], range: [0, 300] }) },
    y: { field: 'value', scale: linearScale({ domain: [0, 20], range: [100, 0] }) },
  },
  coord: cartesian({ x: 20, y: 10, width: 300, height: 100 }),
  markType: 'bar',
});

app.use(chart);
app.render();
```

## 参考

常用入口为 `chartPlugin`、`bandScale`、`linearScale`、`cartesian`、`polar`。

- [使用文档](https://weiliang0121.github.io/rendx/chart/getting-started.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/chart-plugin)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/chart-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
