import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

const channels = ['堂食', '外卖', '自提'];
// 南山店还没报送外卖订单量。省略这条记录，保留中间的空位。
const data = [
  { 门店: '湖滨店', 渠道: '堂食', 订单量: 820 },
  { 门店: '湖滨店', 渠道: '外卖', 订单量: 510 },
  { 门店: '湖滨店', 渠道: '自提', 订单量: 240 },
  { 门店: '西溪店', 渠道: '堂食', 订单量: 430 },
  { 门店: '西溪店', 渠道: '外卖', 订单量: 710 },
  { 门店: '西溪店', 渠道: '自提', 订单量: 320 },
  { 门店: '南山店', 渠道: '堂食', 订单量: 680 },
  { 门店: '南山店', 渠道: '自提', 订单量: 490 },
  { 门店: '滨江店', 渠道: '堂食', 订单量: 350 },
  { 门店: '滨江店', 渠道: '外卖', 订单量: 860 },
  { 门店: '滨江店', 渠道: '自提', 订单量: 280 },
  { 门店: '东站店', 渠道: '堂食', 订单量: 560 },
  { 门店: '东站店', 渠道: '外卖', 订单量: 320 },
  { 门店: '东站店', 渠道: '自提', 订单量: 760 },
];

return chartDemo({ title: '门店订单量（南山店外卖缺报）', choices: ['竖向', '横向'] }, (choice, theme) => {
  const horizontal = choice === '横向';
  const valueAxis = horizontal ? 'x' : 'y';
  const categoryAxis = horizontal ? 'y' : 'x';
  return prepareChartRequest({
    data,
    channels: { [categoryAxis]: '门店', [valueAxis]: '订单量', color: '渠道' },
    theme: { ...theme, colorDomain: channels, palette: [theme.palette[0], theme.palette[3], theme.palette[6]] },
    mark: { type: 'bar', options: { grouped: true, valueAxis } },
    guides: [
      { type: 'grid', axis: valueAxis },
      { type: 'axis', axis: valueAxis, tick: { format: { type: 'number', suffix: '单' } } },
      { type: 'axis', axis: categoryAxis, tickLength: 0 },
      { type: 'legend', x: 0, y: 0, columns: 3, items: channels.map((label) => ({ label })) },
    ],
    tooltip: { width: 150, lineHeight: 18, hit: { axis: categoryAxis } },
  });
});
