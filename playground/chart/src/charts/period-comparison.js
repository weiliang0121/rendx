import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 两年的月度订单分开记录，不能直接按相邻行计算同比。
const previous = [980, 750, 1120, 830, 960, 1380, 1100, 900, 1260, 1440, 1970, 1580];
const current = [1080, 630, 1380, 910, 830, 1640, 1060, 1200, 1440, 1350, 2360, 1690];
const monthly = (values, 年份) => values.map((订单量, i) => ({ 月份: `${i + 1}月`, 年份, 订单量 }));
const data = [...monthly(previous, '上年'), ...monthly(current, '本年')];

return chartDemo({ title: '月度订单同比', choices: ['增量', '增长率'] }, (choice, theme) => {
  const format = choice === '增长率' ? { type: 'number', percent: true } : { type: 'number', suffix: '单' };
  return prepareChartRequest({
    theme,
    data,
    transform: [
      // 透视后每个月只有一行，包含上年和本年两列。
      { type: 'pivot', groupBy: ['月份'], field: '年份', value: '订单量' },
      { type: 'derive', op: 'subtract', left: '本年', right: '上年', as: '增量' },
      { type: 'derive', op: 'divide', left: '增量', right: '上年', as: '增长率' },
    ],
    key: '月份',
    children: [{ type: 'bar', id: choice }],
    channels: { x: '月份', y: choice },
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'grid', axis: 'y', tick: { values: [0] }, stroke: theme.muted },
      { type: 'axis', axis: 'x', tickLength: 0 },
      { type: 'axis', axis: 'y', tick: { format } },
    ],
    tooltip: { width: 128, lineHeight: 18 },
  });
});
