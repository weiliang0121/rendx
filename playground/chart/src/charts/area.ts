import {cartesian, chartPlugin, createAreaMark, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {lineRows} from '../data';
import type {SeriesRow} from '../data';
import {backdrop, createApp} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const areaDemo: ChartDemo = {
  id: 'area',
  title: '面积图',
  summary: '同一份数据换 markType：上边界沿 y、下边界沿基线 0，缺值处上下一起断',
  notes: [
    '和折线图读的是同一个 lineRows、同一套通道，只有 markType 从 line 换成 area——差异全在几何。',
    '下边界由 y 通道的 baseline 决定，不是写死的 y=0：换成 baseline: 100 就是自上而下的面积。',
    '上边界断开时下边界必须一起断，否则会从缺值处折回基线，多出一块三角形。',
  ],
  width: WIDTH,
  height: HEIGHT,
  group: '基础标记',
  draw(container) {
    const plot: PlotRect = {x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 64};
    const app = createApp(container, WIDTH, HEIGHT);
    backdrop(app, plot);

    const chart = chartPlugin<SeriesRow>({
      data: lineRows,
      key: row => `${row.s}-${row.t}`,
      channels: {
        x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
        y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
        series: {field: 's'},
      },
      coord: cartesian(plot),
      markType: 'area',
      marks: [createAreaMark({fill: 'rgba(91,143,249,0.35)', stroke: '#5b8ff9', lineWidth: 1.5})],
    });
    app.use(chart);

    app.render();
    return app;
  },
};
