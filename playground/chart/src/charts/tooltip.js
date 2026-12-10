// 悬停提示：柱 + 线的组合图，鼠标停在哪一列就报那一列的两个指标
// 命中是「逻辑命中」：从像素反解出这一列，不要求指针正好压在柱子或线上
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createLineMark, domainKeys, formatNumber, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 320;

const ACCENT = C.series[1];

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const rows = MONTHS.map((m, i) => ({ m, v: VALUES[i], rate: 12 + (i % 4) * 9 + i * 1.5 }));

// 右边留 56px 给右轴：库不分配 gutter，plot 矩形是调用方给的
const plot = { x: 48, y: 16, width: WIDTH - 104, height: HEIGHT - 82 };

const leftY = linearScale({ domain: [0, 100], range: [plot.height, 0] });
const rightY = linearScale({ domain: [0, 60], range: [plot.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.m,
  channels: {
    x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25 }) },
    y: { field: 'v', baseline: 0, scale: leftY },
  },
  coord: cartesian(plot),
  marks: [{ ...createLineMark({ stroke: ACCENT, strokeWidth: 2 }), type: 'trend' }],
  children: [
    { type: 'bar', id: 'bar' },
    { type: 'trend', id: 'rate', channels: { y: { field: 'rate', baseline: 0, scale: rightY } } },
  ],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { interval: 25 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 28, tick: { maxLabels: 12 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', side: 'left', size: 40, tick: { interval: 25 }, title: { text: '销售额' } },
    { type: 'axis', ...C.guide.axis, axis: 'y', side: 'right', child: 'rate', size: 40, tick: { interval: 20 }, label: { fill: ACCENT }, title: { text: '占比', fill: ACCENT } },
  ],
  tooltip: {
    // 尺寸全是给定量：宽度、行高、内边距、偏移都是像素常量，这里不量文本
    width: 104,
    lineHeight: 16,
    padding: 8,
    offset: [14, 14],
    fontSize: 11,
    // 内容自己拼：子层 id 是给机器的名字，写给人看要自己来
    format: (hit) => {
      const row = rows.find((item) => item.m === hit.key);
      if (!row) return [];
      return [`${hit.key}`, `销售额 ${formatNumber(row.v)}`, `占比 ${formatNumber(row.rate, { precision: 1 })}%`];
    },
    // 准线贴着“命中的那一列”，而不是跟着指针飘：所以看得出吸附到哪了
    crosshair: { stroke: C.faint },
  },
});
app.use(chart);

app.render();

return app;
