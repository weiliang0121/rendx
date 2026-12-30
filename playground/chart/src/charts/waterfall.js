import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 实际销售额比预算高 12 万元，进货成本却多了 14 万元。切换两组数据，对照毛利和最终利润。
const items = [
  { 项目: '销售', 预算: 80, 实际: 92 },
  { 项目: '成本', 预算: -46, 实际: -60 },
  { 项目: '毛利', 合计: true },
  { 项目: '人工', 预算: -12, 实际: -15 },
  { 项目: '店租', 预算: -8, 实际: -8 },
  { 项目: '利润', 合计: true },
];
const kinds = ['增加', '减少', '合计'];

return chartDemo({ title: '门店利润（万元）', choices: ['预算', '实际'] }, (choice, theme) => {
  const data = items.map((item) => {
    if (item.合计) return { 项目: item.项目, 类型: '合计', 合计: true };
    const 变动 = item[choice];
    return { 项目: item.项目, 类型: 变动 > 0 ? '增加' : '减少', 变动 };
  });

  return prepareChartRequest({
    data,
    // 合计从零画到当前余额，下一项仍从该余额开始。查看数据时可对照变动额与两个端点。
    transform: [{ type: 'waterfall', field: '变动', total: '合计', as: ['start', 'end'] }],
    key: '项目',
    channels: { x: '项目', y: { field: 'end', scale: { type: 'linear', domain: [0, 100] } }, color: '类型' },
    theme: { ...theme, colorDomain: kinds, palette: [theme.palette[3], theme.palette[6], theme.palette[0]] },
    mark: 'bar',
    guides: [
      { type: 'grid', axis: 'y', tick: { interval: 20 } },
      { type: 'axis', axis: 'y', tick: { interval: 20 } },
      { type: 'axis', axis: 'x', tickLength: 0 },
      { type: 'legend', x: 0, y: 0, columns: 3, items: kinds.map((label) => ({ label })) },
    ],
  });
});
