import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 每个产品一行。把两列销售额转成两行后，两个渠道就能共用同一条数值轴。
const data = [
  { 产品: '无线降噪耳机', 线上: 172000, 门店: 51000 },
  { 产品: '智能运动手表', 线上: 86000, 门店: 113000 },
  { 产品: '便携蓝牙音箱', 线上: 54000, 门店: 97000 },
  { 产品: '机械键盘套装', 线上: 110000, 门店: 28000 },
  { 产品: '无线充电底座', 线上: 98000, 门店: 63000 },
  { 产品: '高清网络摄像头', 线上: 68000, 门店: 36000 },
  { 产品: '轻量游戏鼠标', 线上: 127000, 门店: 59000 },
  { 产品: '多口快充电源', 线上: 83000, 门店: 72000 },
];
const channels = ['线上', '门店'];

return chartDemo({ title: '分渠道销售额', choices: ['金额', '占比'] }, (choice, theme) => {
  const percent = choice === '占比';
  const format = percent ? { type: 'number', percent: true } : { type: 'number', compact: 'zh', suffix: '元' };

  return prepareChartRequest({
    data,
    transform: [
      { type: 'fold', fields: channels, as: ['渠道', '销售额'] },
      // 保留每个渠道的原始金额。末步堆叠会自动把起点接到 y0。
      { type: 'stack', field: '销售额', groupBy: ['产品'], normalize: percent, as: ['起点', '终点'] },
    ],
    channels: { x: '产品', y: '终点', color: '渠道' },
    theme: { ...theme, colorDomain: channels, palette: [theme.palette[0], theme.palette[5]] },
    mark: { type: 'bar', options: { width: 0.78 } },
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'y', tick: { format } },
      { type: 'axis', axis: 'x', tickLength: 0 },
      { type: 'legend', x: 0, y: 0, columns: 2, items: channels.map((label) => ({ label })) },
    ],
  });
});
