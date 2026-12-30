// 刷选：拖出一段区间，按数据算出选中了哪些行
// 刷选按坐标范围返回数据行，折线等共享图元的系列也能逐行选择。
import { App, Node, isSecondaryTouch } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, formatNumber, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 320;

const plot = { x: 48, y: 16, width: WIDTH - 76, height: HEIGHT - 82 };

// 24 个点：x 是连续量（不是类别），所以刷选能给出真正的数值区间
const rows = Array.from({ length: 24 }, (_, i) => ({ x: i + 1, v: 40 + Math.round(28 * Math.sin(i / 3.4) + i * 1.4) }));

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// 顶上一行字：报“选中了几行、区间是多少”。位置是给定的常量，不量文本
const status = Node.create('text', { fill: C.ink, fontSize: 12, fontFamily: 'inherit', textAnchor: 'start', dominantBaseline: 'auto' });
const hint = '水平拖动超过 4 像素选择区间，点击绘图区外清除';
status.shape.from(hint, plot.x, 14);
app.scene.add(status);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.x,
  channels: {
    x: { field: 'x', type: 'continuous', scale: linearScale({ domain: [0, 25], range: [0, plot.width] }) },
    y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [plot.height, 0] }) },
  },
  coord: cartesian(plot),
  markType: 'point',
  marks: [],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { interval: 20 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 28, tick: { interval: 5 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', side: 'left', size: 40, tick: { interval: 20 }, title: { text: '读数' } },
  ],
  brush: {
    // 单轴选区：框在竖直方向铺满 plot，看起来就是一段区间
    axes: 'x',
    threshold: 4,
    fill: 'rgba(91, 143, 249, 0.14)',
    stroke: C.series[0],
    // 松手才回调一次：拖拽过程中不叫，免得每帧都跑一遍上位逻辑
    onSelect: (selection) => {
      const range = selection.x;
      const count = selection.keys.length;
      const text = range === null ? `选中 ${count} 行` : `选中 ${count} 行 · 区间 ${formatNumber(range[0], { precision: 1, trim: true })} – ${formatNumber(range[1], { precision: 1, trim: true })}`;
      status.shape.from(text, plot.x, 14);
      app.render();
    },
  },
});
app.use(chart);

// 绘图区内的按下事件已经启动刷选。只在区外清除上一次结果。
app.scene.on('pointerdown', ({ offsetX, offsetY, nativeEvent }) => {
  if (!chart.brushSelection || isSecondaryTouch(nativeEvent) || nativeEvent?.button !== 0) return;
  if (offsetX >= plot.x && offsetX <= plot.x + plot.width && offsetY >= plot.y && offsetY <= plot.y + plot.height) return;
  chart.clearBrush();
  status.shape.from(hint, plot.x, 14);
  app.render();
});

app.render();

return app;
