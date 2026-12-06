import {cartesian, chartPlugin, createLineMark, domainRange, linearScale} from 'rendx-chart-plugin';

import type {PlotRect} from 'rendx-chart-plugin';

import {lineRows} from '../data';
import type {SeriesRow} from '../data';
import {backdrop, createApp} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 300;

export const lineDemo: ChartDemo = {
  id: 'line',
  title: '折线图',
  summary: '单系列 24 点，t=8、9 连续缺值 → 断成 2 段；一个系列只有一个节点',
  notes: [
    '系列 mark 是「一个系列一个节点」：24 个点画成一条 path，不是 24 个节点。点图那页是反过来的。',
    '缺值用 null 而不是 0：0 会真的画一条贴底的水平线，null 才断成两段，不会折回去连出一个假山峰。',
    '组内强制按 x 升序——这条不能交给调用方，乱序数据画折线会来回折。',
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
      markType: 'line',
      marks: [createLineMark({stroke: '#5b8ff9', lineWidth: 2})],
    });
    app.use(chart);

    app.render();
    return app;
  },
};
