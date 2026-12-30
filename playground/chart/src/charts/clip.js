// plot 裁剪：y 域写死 [0, 80]，值到 95 —— 溢出的柱子被裁在 plot 边缘
// 左边用默认 clip:true，右边 clip:false，两边是同一份数据与同一套标度
// 这段代码就是真跑的那份：改了直接按 Run 重画，Reset 回到这里。
import { App } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 300;
const HEIGHT = 260;

// ── 同一份数据画两遍，只有 clip 不同 ──
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const rows = MONTHS.map((m, i) => ({ m, v: VALUES[i] }));

// 两块并排：容器由页面给，这里是示例自己的排版
container.style.display = 'flex';
container.style.gap = '12px';
container.style.alignItems = 'flex-start';

function mountChart(clipped) {
  const host = document.createElement('div');
  host.style.cssText = 'flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:6px;';

  const caption = document.createElement('div');
  caption.textContent = clipped ? 'clip: true（默认）' : 'clip: false';
  caption.style.cssText = `font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:${C.muted};`;
  host.append(caption);
  container.append(host);

  // 顶部留出 56px：未裁剪时柱顶会钻进这条带子里，正是要看的差别
  const plot = { x: 44, y: 56, width: WIDTH - 60, height: HEIGHT - 96 };
  const app = new App({ width: WIDTH, height: HEIGHT });
  app.mount(host);
  app.use(
    chartPlugin({
      data: rows,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.3 }) },
        // 传实例 = 域由调用方定死。83 / 88 / 95 三个值在域外，画不画得住就看 clip
        y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 80], range: [plot.height, 0] }) },
      },
      coord: cartesian(plot),
      clip: clipped,
      guides: [
        { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4, maxLabels: 6 } },
        { type: 'axis', ...C.guide.axis, axis: 'y', size: 40, tick: { count: 4, maxLabels: 6 }, title: { text: '万元' } },
        { type: 'axis', ...C.guide.axis, axis: 'x', size: 28, tick: { maxLabels: 6 } },
      ],
    }),
  );
  app.render();
  return app;
}

const clipped = mountChart(true);
const unclipped = mountChart(false);

// 返回 app：重跑前 playground 会先调它的 dispose()，不收的话旧 App 的事件会留在内存里
return [clipped, unclipped];
