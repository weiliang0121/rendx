// 组合图：柱读 v 看左轴、线读 rate 看右轴
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createLineMark, domainKeys, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// 线和右轴同一支颜色：一眼看出「这条线读的是右边那把尺」，而不是和柱子混成一色
const ACCENT = C.series[1];

// ── 数据：12 个月，两个量级差很大的指标 ──
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const rows = MONTHS.map((m, i) => ({ m, v: VALUES[i], rate: 12 + (i % 4) * 9 + i * 1.5 }));

// 右边留 56px 给右轴：库不分配 gutter，plot 矩形是你给的，放不下就会画到画布外面
const plot = { x: 48, y: 16, width: WIDTH - 104, height: HEIGHT - 72 };

// 两个量级差很大，所以各给一个域：销售额 [0, 100]、占比 [0, 60]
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
    // 图级 x：两个子层共用同一份，只算一次
    x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25 }) },
    // 图级 y：给柱用，也顺带定义了左轴
    y: { field: 'v', baseline: 0, scale: leftY },
  },
  coord: cartesian(plot),
  // 线的颜色由 mark 定义给：内置 line 是默认蓝，这里注册一个换色的同类
  marks: [{ ...createLineMark({ stroke: ACCENT, strokeWidth: 2 }), type: 'trend' }],
  children: [
    // 顺序即 z 序：柱在下、线在上。运行中新增的行也会插回自己那一段，不会盖到线上面
    { type: 'bar', id: 'bar' },
    {
      type: 'trend',
      id: 'rate',
      // 只有这个子层覆盖 y：x 没声明，所以还是图级那一份，两条图才对得齐
      channels: { y: { field: 'rate', baseline: 0, scale: rightY } },
    },
  ],
  guides: [
    // 网格读图级的 y（左轴那一份），落在 marks 之下
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { interval: 25 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 28, tick: { maxLabels: 12 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', side: 'left', size: 40, tick: { interval: 25 }, title: { text: '销售额' } },
    // 右轴的刻度来自 rate 子层自己的标度：child 指向它，而不是图级那份
    { type: 'axis', ...C.guide.axis, axis: 'y', side: 'right', child: 'rate', size: 40, tick: { interval: 20 }, label: { fill: ACCENT }, title: { text: '占比', fill: ACCENT } },
  ],
});
app.use(chart);

app.render();

return app;
