import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 模拟网店一周的记录。每行统计四小时，七列从周一排到周日。
const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const periods = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'];
const visits = [
  [64, 39, 0, 51, 76, 185, 148],
  [83, 95, 86, 102, 114, 94, 88],
  [286, 257, 223, 267, 301, 418, 394],
  [342, 378, 324, 361, 407, 524, 496],
  [237, 218, 254, null, 448, 462, 373],
  [413, 384, 439, 467, 672, 558, 424],
];
const orders = [
  [4, 2, 0, 3, 6, 11, 8],
  [7, 8, 5, 9, 11, 4, 6],
  [24, 21, 17, 22, 25, 47, 42],
  [36, 41, 34, 39, 46, 66, 58],
  [16, 17, 19, null, 36, 51, 34],
  [31, 28, 32, 35, 37, 43, 29],
];
const data = periods.flatMap((时段, i) => days.map((星期, j) => ({ 星期, 时段, 访问量: visits[i][j], 成交数: orders[i][j] })));

return chartDemo({ title: '网店一周分时表现', choices: ['访问量', '成交数'] }, (choice, theme) => {
  // 两种主题都让高值与背景对比最强。周三凌晨记录为 0，周四 16–20 时缺测，留白。
  const palette = [...theme.palette].reverse();
  const step = choice === '访问量' ? 100 : 10;
  const items = palette.map((color, i) => ({
    color,
    label: i === palette.length - 1 ? `≥${i * step}` : `${i * step}–${(i + 1) * step - 1}`,
  }));
  items.push({ color: theme.background, label: '空白为缺测' });

  return prepareChartRequest({
    theme,
    data,
    channels: {
      x: '星期',
      y: '时段',
      value: { field: choice, scale: { type: 'linear', domain: [0, step * palette.length] } },
    },
    mark: { type: 'heatmap', options: { palette, gap: 2 } },
    guides: [
      { type: 'axis', axis: 'x', side: 'top', line: { hidden: true }, tickLength: 0, tick: { maxLabels: days.length } },
      { type: 'axis', axis: 'y', line: { hidden: true }, tickLength: 0, tick: { maxLabels: periods.length } },
      { type: 'legend', x: 6, y: 0, columns: items.length, items },
    ],
    tooltip: { width: 120, lineHeight: 18 },
  });
});
