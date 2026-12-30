// 帕尔默群岛的 344 只企鹅中，342 只有喙长记录。切换组距，比较分布的细节。
import { applyChartTransforms, prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';
import penguins from './data/penguins.js';

return chartDemo({ title: '企鹅喙长分布（mm）', choices: ['2 mm', '1 mm', '5 mm'] }, (choice, theme) => {
  const step = parseInt(choice, 10);
  const bins = applyChartTransforms(penguins, [
    { type: 'filter', field: 'billLength', op: 'notNull' },
    { type: 'bin', field: 'billLength', step, as: ['start', 'end'] },
    { type: 'aggregate', groupBy: ['start', 'end'], count: true },
    { type: 'sort', field: 'start' },
  ]);

  // [56, 58) 表示 56 ≤ 喙长 < 58。这个区间没有企鹅，也要给它留一个柱位。
  const data = [];
  let next = bins[0].start;
  for (const { start, end, count } of bins) {
    while (next < start) {
      data.push({ interval: `[${next}, ${next + step})`, count: 0 });
      next += step;
    }
    data.push({ interval: `[${start}, ${end})`, count });
    next = end;
  }

  return prepareChartRequest({
    theme,
    data,
    key: 'interval',
    channels: {
      x: { field: 'interval', scale: { type: 'band', paddingInner: 0.04, paddingOuter: 0 } },
      y: { field: 'count', baseline: 0, scale: { type: 'linear', nice: true } },
    },
    children: [{ type: 'bar', id: '企鹅数' }],
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'x' },
      { type: 'axis', axis: 'y', tick: { format: { type: 'number', suffix: ' 只' } } },
    ],
    tooltip: { width: 100, lineHeight: 18 },
  });
});
