import {cartesian, chartPlugin, createPointMark, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {lineRows} from '../data';
import type {SeriesRow} from '../data';
import {backdrop, createApp} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const pointDemo: ChartDemo = {
  id: 'point',
  title: '点图',
  summary: '逐行 mark：24 行 = 24 个节点，缺值那 2 行不画但节点还在',
  notes: [
    '和折线图同一份数据、同一套通道，但 point 是逐行 mark：一个数据行一个节点，所以能单独 hover、单独换色。',
    '缺值行保留节点身份（key 还在 join 表里），只是 setVisible(false)；补上值就地恢复，不用重建。',
    '节点池按 key 复用：数据滚动时进出窗口的行只是 park/restore，建节点的成本才是这套池子真正省下的东西。',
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
        y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
        series: {field: 's'},
      },
      coord: cartesian(plot),
      markType: 'point',
      marks: [createPointMark({r: 4, fill: '#5b8ff9'})],
    });
    app.use(chart);

    app.render();
    return app;
  },
};
