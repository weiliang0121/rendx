import { createMiniChart } from '@weiliang0121/rendx-mini-chart';

import type { MiniChartSpec } from '@weiliang0121/rendx-mini-chart';
import type { ViewAdapter, ViewConfig } from '@weiliang0121/rendx-runtime';

const PALETTES = {
  light: { track: '#e5e7eb', colors: ['#087c6e', '#ac6617', '#4965b8', '#b7426b'] },
  dark: { track: '#343e4c', colors: ['#49d2bd', '#ffbc5c', '#91aaff', '#f791b2'] },
};

function themed({ data, theme }: ViewConfig<MiniChartSpec>): MiniChartSpec {
  const { track, colors } = PALETTES[theme];
  switch (data.type) {
    case 'line':
    case 'area':
      return { ...data, stroke: data.stroke ?? colors[0] };
    case 'bar':
      return { ...data, fill: data.fill ?? colors[0] };
    case 'box':
      return { ...data, stroke: data.stroke ?? colors[0], fill: data.fill ?? track };
    case 'progress':
      return { ...data, fill: data.fill ?? colors[0], track: data.track ?? track };
    case 'segments':
      return {
        ...data,
        track: data.track ?? track,
        segments: data.segments.map((entry, i) => ({ ...entry, fill: entry.fill ?? colors[i % colors.length] })),
      };
    case 'qr':
      // 二维码保留编码方指定的颜色或默认黑白对比。
      return data;
  }
}

export const miniChartAdapter: ViewAdapter<HTMLElement, MiniChartSpec> = (host, initial, onDispose) => {
  const chart = createMiniChart(initial.size, themed(initial));
  onDispose(() => chart.dispose());
  host.append(chart.el);

  return {
    update(next, previous, patch) {
      // 先校验数据再改尺寸，失败时保留原画面。
      if ('data' in patch || next.theme !== previous.theme) chart.update(themed(next));
      if (next.size !== previous.size) chart.resize(next.size);
    },
    exportSVG: () => new XMLSerializer().serializeToString(chart.el),
  };
};
