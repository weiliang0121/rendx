import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {monthRows} from '../data';
import type {MonthRow} from '../data';
import {backdrop, createApp, text} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const barDemo: ChartDemo = {
  id: 'bar',
  title: '柱状图',
  summary: '类别轴 + 基线 0：柱宽来自 band 标度的 bandwidth()，y 域由数据聚合',
  notes: [
    '柱宽不是传数值，而是来自 band 标度的 bandwidth()：类别数一变，柱宽自己跟着变，不会溢出 plot。',
    'baseline: 0 同时管两件事——把 0 并进 y 域、让柱底画在 0 上。少了它，0 落在域外，柱底会跑到 plot 外面。',
    '类别标签压在柱心：位置由 chart.scales.x.map() 算出，不需要量文本宽度，换字体也不会错位。',
  ],
  width: WIDTH,
  height: HEIGHT,
  group: '基础标记',
  draw(container) {
    const plot: PlotRect = {x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 64};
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
    });
    app.use(chart);

    // 标签位置由标度算出：既对上柱心，也示范「拿到 scale 之后自己画装饰」
    for (const row of monthRows) {
      const cx = plot.x + chart.scales.x.map(row.m);
      const cy = plot.y + chart.scales.y.map(row.v);
      text(app, row.m, cx, plot.y + plot.height + 14);
      text(app, String(row.v), cx, cy - 9, 10, '#98a2b3');
    }

    app.render();
    return app;
  },
};
