import {Node} from 'rendx-engine';
import {bandScale, boxDomain, boxValueChannels, cartesian, chartPlugin, domainKeys, groupBox, linearScale} from 'rendx-chart-plugin';

import type {BoxDatum, PlotRect} from 'rendx-chart-plugin';

import {scoreRows} from '../data';
import {backdrop, createApp, text} from '../drawing';
import type {ChartDemo} from '../types';

const WIDTH = 640;
const HEIGHT = 320;

export const boxDemo: ChartDemo = {
  id: 'box',
  title: '箱线图',
  summary: 'groupBox 出五数概括，一个节点一条 path 画完箱 / 须 / 中位线 / 异常点',
  notes: [
    '统计与几何分开：stat/box.ts 只算分位数与 Tukey 栅栏，不碰坐标；换坐标、换方向都不用重算统计。',
    '须端取栅栏内「最远的实际观测」，不是栅栏本身——栅栏是界，不是数据点，画在界上会凭空多出一段。',
    '一个节点一条 path 是有代价的：整箱只有一种 fill 和一种 stroke，中位线没法单独加粗。要那样就再叠一个子层。',
  ],
  width: WIDTH,
  height: HEIGHT,
  group: '组合与统计',
  draw(container) {
    const plot: PlotRect = {x: 52, y: 24, width: WIDTH - 96, height: HEIGHT - 84};
    const app = createApp(container, WIDTH, HEIGHT);
    backdrop(app, plot);

    const {boxes} = groupBox(scoreRows, {x: 'team', y: 'score'});
    const yScale = linearScale({domain: boxDomain(boxes), range: [plot.height, 0]});

    const chart = chartPlugin<BoxDatum>({
      data: boxes,
      key: row => row.x,
      channels: {
        x: {
          field: 'x',
          scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.45}),
        },
        ...boxValueChannels(boxes, {scale: yScale}),
      },
      coord: cartesian(plot),
      children: [
        {type: 'box', id: 'box'},
        // 均值点：共用同一个值标度实例，只换字段——子层覆盖只影响它声明过的通道
        {type: 'point', id: 'mean', channels: {y: {field: 'mean', scale: yScale}}},
      ],
    });
    app.use(chart);

    // y 轴网格与刻度
    for (const value of [50, 60, 70, 80, 90, 100, 110]) {
      const y = plot.y + yScale.map(value);
      if (y < plot.y - 0.5 || y > plot.y + plot.height + 0.5) continue;
      const grid = Node.create('rect', {fill: '#eef1f6'});
      grid.shape.from(plot.x, y, plot.width, 1);
      app.scene.add(grid);
      text(app, String(value), plot.x - 16, y, 10, '#98a2b3');
    }

    // x 轴类别标签：类别中心由同一个 band 标度给出
    const xScale = chart.scalesOf('box').x;
    for (const box of boxes) text(app, String(box.x), plot.x + xScale.map(box.x), plot.y + plot.height + 18);

    app.render();
    return app;
  },
};
