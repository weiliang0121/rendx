// 坐标轴 / 网格 / 图例：三个 guide，全部显式尺寸
// 这段代码就是真跑的那份：改了直接按 Run 重画，Reset 回到这里。
import { App } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 320;

// ── 数据：12 个月的实测值，另有一条目标线 ──
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const TARGET = 70;
const rows = MONTHS.map((m, i) => ({ m, v: VALUES[i], target: TARGET }));

// plot 的四周留白由调用方给定：左边放 y 轴标签，下面放 x 轴标签，右上一个图例
const plot = { x: 56, y: 28, width: WIDTH - 80, height: HEIGHT - 76 };
// 两个子层共用这一份标度：域是给定的 [0, 100]，不跟数据跑
const yScale = linearScale({ domain: [0, 100], range: [plot.height, 0] });
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.m,
  channels: {
    x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.3 }) },
    // 传实例 = 域由调用方定死：柱和线共用**同一个** y 标度，两条图才对得齐
    y: { field: 'v', baseline: 0, scale: yScale },
  },
  coord: cartesian(plot),
  children: [
    { type: 'bar', id: 'bar' },
    // 目标线读自己的字段，但用同一份标度实例：换字段不等于换量纲
    { type: 'line', id: 'target', channels: { y: { field: 'target', scale: yScale } } },
  ],
  guides: [
    // 网格在 marks 之下：横线不会把柱子切成条纹
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5, maxLabels: 8 } },
    // 轴带的厚度、刻度数、标签间距全是给定的，没有一项来自文本测量
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 32, tick: { maxLabels: 12 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 44, tick: { count: 5, maxLabels: 8 }, title: { text: '万元' } },
    // 图例按格子摆：每格 96×18，两列；位置也是给定的
    {
      type: 'legend',
      ...C.guide.legend,
      x: plot.x + plot.width - 200,
      y: 4,
      itemWidth: 100,
      itemHeight: 18,
      columns: 2,
      items: [
        { label: '实测', color: C.series[0], shape: 'rect' },
        { label: '目标', color: C.series[1], shape: 'line' },
      ],
    },
  ],
});
app.use(chart);

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()，不收的话旧 App 的事件会留在内存里
return app;
