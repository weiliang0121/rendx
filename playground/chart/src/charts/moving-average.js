import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 4 月的模拟访问量按日期排好，每天一行，窗口里的行数就对应天数。
const visits = [420, 540, 470, 620, 510, 340, 280, 530, 690, 580, 780, 640, 410, 370, 740, 860, 710, 940, 810, 560, 490, 790, 680, 830, 650, 720, 430, 360, 610, 540];
const data = visits.map((value, i) => ({ day: `4/${i + 1}`, visits: value }));

return chartDemo({ title: '每日访问量（次）', choices: ['3 日', '7 日', '14 日'] }, (choice, theme) => {
  const days = parseInt(choice, 10);
  const [average, , daily] = theme.palette;
  // 均值始终在原始访问量的范围内，两条线共用同一纵轴。
  const scale = { type: 'linear', domain: [200, 1000] };

  return prepareChartRequest({
    theme,
    data,
    // 从当天往前取最多 days 行，月初不足一个窗口时按已有天数求平均。
    transform: [{ type: 'window', op: 'movingAverage', field: 'visits', window: days, as: 'avg' }],
    channels: { x: 'day', y: { field: 'visits', scale } },
    children: [
      { type: 'line', id: '当日', options: { stroke: daily, strokeWidth: 1.5 } },
      { type: 'line', id: `${choice}均线`, channels: { y: { field: 'avg', scale } }, options: { stroke: average, strokeWidth: 2.5 } },
    ],
    tooltip: { width: 140, lineHeight: 18 },
    guides: [
      { type: 'grid', axis: 'y', tick: { interval: 200 } },
      { type: 'axis', axis: 'y', tick: { interval: 200 } },
      { type: 'axis', axis: 'x' },
      {
        type: 'legend',
        x: 0,
        y: 0,
        columns: 2,
        items: [
          { label: '当日', color: daily, shape: 'line' },
          { label: `${choice}均线`, color: average, shape: 'line' },
        ],
      },
    ],
  });
});
