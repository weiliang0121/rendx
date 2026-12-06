import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {monthRows} from '../data';
import type {MonthRow} from '../data';
import {backdrop, createApp, text} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const composeDemo: ChartDemo = {
  id: 'compose',
  title: '组合图',
  summary: '柱读 v 看左轴、线读 rate 看右轴：两个子层各持节点表与 join',
  notes: [
    'children 里的每一项都有独立的节点表、join 和标度表——共用一份 Map<Key, Node> 的话，后画的子层会拿前一个的节点当自己要复用的对象。',
    '子层只重算它真正声明过的通道：这里只有 rate 子层覆盖了 y，所以 x 仍然是图级那一份，两边才对得齐。',
    '双轴不是「两个坐标系」：两条曲线共用同一个 cartesian，只是各自的 y 域不同，所以左右刻度可以各标各的。',
  ],
  width: WIDTH,
  height: HEIGHT,
  group: '组合与统计',
  draw(container) {
    const plot: PlotRect = {x: 44, y: 20, width: WIDTH - 108, height: HEIGHT - 64};
    const app = createApp(container, WIDTH, HEIGHT);
    backdrop(app, plot);

    const chart = chartPlugin<MonthRow>({
      data: monthRows,
      key: row => row.m,
      channels: {
        x: {
          field: 'm',
          scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25}),
        },
        y: {
          field: 'v',
          baseline: 0,
          scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]}),
        },
      },
      coord: cartesian(plot),
      children: [
        {type: 'bar', id: 'bar'},
        {
          type: 'line',
          id: 'rate',
          channels: {
            y: {
              field: 'rate',
              baseline: 0,
              scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]}),
            },
          },
        },
      ],
    });
    app.use(chart);

    // 左右两个轴各画一条刻度：域不同，所以位置也各算各的
    const left = chart.scalesOf('bar').y;
    const right = chart.scalesOf('rate').y;
    for (const value of [0, 25, 50, 75, 100]) {
      text(app, String(value), plot.x - 12, plot.y + left.map(value), 10, '#98a2b3');
    }
    for (const value of [0, 10, 20, 30]) {
      const y = plot.y + right.map(value);
      if (y < 0 || y > plot.y + plot.height) continue;
      text(app, String(value), plot.x + plot.width + 22, y, 10, '#7b9ee8');
    }

    app.render();
    return app;
  },
};
