import {bandScale, cartesian, chartPlugin, createBarMark, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {deptRows} from '../data';
import type {DeptRow} from '../data';
import {backdrop, createApp, text} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const horizontalBarDemo: ChartDemo = {
  id: 'bar-horizontal',
  title: '横向条形图',
  summary: 'valueAxis: x —— 值轴走 x、类别轴走 y，同一份数据换个方向读',
  notes: [
    'mark 的 valueAxis 决定哪根轴是「值」：设成 x，柱宽就来自 x 的线性标度，柱高来自 y 的 band 带宽。',
    '类别轴在 y 上时，band 标度管的是行高；类别名一长也不用挤，标签在 plot 左侧外面。',
    '基线依旧是通道属性：x 通道写 baseline: 0，柱子的左端才落在 0 上，而不是贴着 plot 左边框。',
  ],
  width: WIDTH,
  height: HEIGHT,
  group: '基础标记',
  draw(container) {
    const plot: PlotRect = {x: 60, y: 20, width: WIDTH - 96, height: HEIGHT - 64};
    const app = createApp(container, WIDTH, HEIGHT);
    backdrop(app, plot);

    const chart = chartPlugin<DeptRow>({
      data: deptRows,
      key: row => row.dept,
      channels: {
        x: {
          field: 'n',
          baseline: 0,
          scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [0, plot.width]}),
        },
        y: {
          field: 'dept',
          scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.height], paddingInner: 0.3}),
        },
      },
      coord: cartesian(plot),
      marks: [createBarMark({valueAxis: 'x', fill: '#9270ca'})],
    });
    app.use(chart);

    for (const row of deptRows) {
      const cy = plot.y + chart.scales.y.map(row.dept);
      text(app, row.dept, plot.x - 26, cy, 11);
      text(app, String(row.n), plot.x + chart.scales.x.map(row.n) + 16, cy, 10, '#98a2b3');
    }

    app.render();
    return app;
  },
};
