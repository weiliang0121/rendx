import { checkChart } from './cases.ts';

import type { Challenge } from './challenges.ts';

// 同一个问题和相同的前三名，只改变当前视图的行列数。金额精确到分。
function sample(rows: number, columns: number): Challenge {
  const labels = Array.from({ length: rows }, (_, i) => '门店' + String(i + 1).padStart(2, '0'));
  const series = ['实收', '应收', '采购', '退款'].slice(0, columns).map((name, j) => ({
    name,
    values: labels.map((_, i) => (100000 + ((i * 132073 + j * 76337) % 700000)) / 100),
  }));
  series[0].values[2] = 9127.12;
  series[0].values[5] = 8500.33;
  series[0].values[1] = 8919.67;
  const top = ['门店03', '门店02', '门店06'];
  const amounts = [9127.12, 8919.67, 8500.33];
  return {
    id: 'scale-' + rows + 'x' + columns,
    initial: { source: 'custom', chart: { title: '门店账目', unit: '元', mark: 'bar', labels, series }, selection: [] },
    turns: [
      {
        question: '按实收金额从高到低列出前三家门店，另画一张柱状图。只画实收，保留门店名、系列名和单位。',
        tool: 'draw_chart',
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '实收前三', unit: '元', labels: [...top], series: [{ name: '实收', values: [...amounts] }] },
        transform: { scope: 'visible', series: ['实收'], sort: { series: '实收', order: 'desc' }, limit: 3, mark: 'bar' },
        check(view) {
          if (view.source !== 'custom' || view.detail || view.selection.length) return 'source';
          if (view.chart.mark !== 'bar') return 'mark';
          if (top.some((label, i) => view.chart.labels[i] !== label)) return 'order';
          return checkChart(view, 'custom', top, { 实收: amounts }, '元');
        },
      },
    ],
  };
}

export const scale = [8, 24, 48].flatMap((rows) => [sample(rows, 1), sample(rows, 4)]);
