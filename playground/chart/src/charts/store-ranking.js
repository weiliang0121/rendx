import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 每家门店各有工作日和周末两条记录，金额单位为元。
const stores = [
  ['湖滨店', 63200, 510, 48300, 350],
  ['西溪店', 39900, 410, 31000, 290],
  ['南山店', 60300, 360, 47000, 250],
  ['城北店', 42800, 490, 26400, 385],
  ['东站店', 74700, 960, 39200, 530],
  ['滨江店', 69400, 425, 21900, 195],
  ['运河店', 38200, 250, 37200, 230],
  ['武林店', 78900, 730, 47400, 310],
];
const data = stores.flatMap(([门店, weekday, n, weekend, m]) => [
  { 门店, 销售额: weekday, 订单量: n },
  { 门店, 销售额: weekend, 订单量: m },
]);

return chartDemo({ title: '门店前五名', choices: ['销售额', '订单量', '客单价'] }, (choice, theme) => {
  const suffix = choice === '订单量' ? '单' : '元';
  return prepareChartRequest({
    theme,
    data,
    transform: [
      // 先分别求和再相除，让每笔订单在客单价中权重相同。
      {
        type: 'aggregate',
        groupBy: ['门店'],
        measures: [
          { op: 'sum', field: '销售额' },
          { op: 'sum', field: '订单量' },
        ],
      },
      { type: 'derive', op: 'divide', left: '销售额', right: '订单量', as: '客单价' },
      { type: 'sort', field: choice, order: 'desc' },
      { type: 'limit', count: 5 },
    ],
    key: '门店',
    channels: { x: choice, y: '门店' },
    children: [{ type: 'bar', id: choice, options: { valueAxis: 'x', width: 0.65 } }],
    guides: [
      { type: 'grid', axis: 'x' },
      { type: 'axis', axis: 'x', tick: { format: { type: 'number', compact: 'zh', suffix } } },
      { type: 'axis', axis: 'y', tickLength: 0 },
    ],
    tooltip: { width: 132, lineHeight: 18, hit: { axis: 'y' } },
  });
});
