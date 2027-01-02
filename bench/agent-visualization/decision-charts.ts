import { checkChart, WEEK } from './cases.ts';

import type { CaseTurn } from './cases.ts';
import type { Challenge } from './challenges.ts';
import type { ChartData, Detail, View } from '../../playground/agent/src/protocol.ts';

type Mark = ChartData['mark'];

interface ExpectedChart {
  source: View['source'];
  labels: string[];
  series: Record<string, number[]>;
  unit: string;
  title?: string;
  selection?: string[];
  detail?: Detail;
}

// 数组只记录阅读任务的偏好。单个 mark 表示用户明确指定了图形或要求沿用原图。
function draw(id: string, question: string, args: CaseTurn['args'], expected: ExpectedChart, marks: Mark | Mark[], initial?: View): Challenge {
  const { source, labels, series, unit, title, selection = [], detail } = expected;
  const check: CaseTurn['check'] = (view) => {
    const error = checkChart(view, source, labels, series, unit);
    if (error || view.source === 'diagram') return error;
    if (labels.some((label, i) => view.chart.labels[i] !== label) || Object.keys(series).some((name, i) => view.chart.series[i].name !== name)) return 'order';
    if (title !== undefined && title !== view.chart.title) return 'title';
    if (typeof marks === 'string' && marks !== view.chart.mark) return 'mark';
    if (view.detail?.type !== detail?.type) return 'mode';
    if (detail?.type === 'dispatch' && view.detail?.type === 'dispatch' && detail.percent !== view.detail.percent) return 'percent';
    if (detail?.type === 'linked' && view.detail?.type === 'linked' && detail.focus !== view.detail.focus) return 'focus';
    if (selection.length !== view.selection.length || selection.some((label) => !view.selection.includes(label))) return 'selection';
    return null;
  };
  return {
    id: 'decision-' + id,
    initial,
    turns: [{ tool: 'draw_chart', question, args, check, preferredMarks: Array.isArray(marks) ? marks : undefined }],
  };
}

// 同组问题从同一份记录出发。离线工具参数和判分用的快照分别维护。
const DAILY: ExpectedChart = { source: 'daily', labels: WEEK, series: { 订单量: [78, 112, 96, 135, 111, 123, 109] }, unit: '单' };
const CHANNELS: ExpectedChart = { source: 'channel', labels: WEEK, series: { App: [40, 68, 50, 70, 90, 71, 54], Web: [38, 44, 46, 65, 21, 52, 55] }, unit: '单' };

const SOLAR = '屋顶电站 3月、4月、5月、6月的发电量依次是 860、1120、955、1310 千瓦时。系列叫“发电量”，单位写“千瓦时”。';
const SALT = '海湾浮标在 06时、09时、12时、15时测得盐度 31.2、30.8、30.8、31.5。横轴照这个顺序，系列名“盐度”，无单位。';
const SALT_ARGS = { source: 'custom', scope: 'all', title: '海湾浮标', labels: ['06时', '09时', '12时', '15时'], series: [{ name: '盐度', values: [31.2, 30.8, 30.8, 31.5] }], unit: '' };
const SALT_DATA: ExpectedChart = { source: 'custom', labels: ['06时', '09时', '12时', '15时'], series: { 盐度: [31.2, 30.8, 30.8, 31.5] }, unit: '' };

const TRACK = '按巡检路线画出轨道高差，横轴依次是 K8、K6、K4、K2。图例按“左轨”“右轨”排列，左轨为 -1.5、0、2、-0.5，右轨为 0、0.5、-1、1，单位写“毫米”。';
const TRACK_ARGS = {
  source: 'custom',
  scope: 'all',
  title: '轨道高差',
  labels: ['K8', 'K6', 'K4', 'K2'],
  series: [
    { name: '左轨', values: [-1.5, 0, 2, -0.5] },
    { name: '右轨', values: [0, 0.5, -1, 1] },
  ],
  unit: '毫米',
};
const TRACK_DATA: ExpectedChart = { source: 'custom', labels: ['K8', 'K6', 'K4', 'K2'], series: { 左轨: [-1.5, 0, 2, -0.5], 右轨: [0, 0.5, -1, 1] }, unit: '毫米' };

const THEATRE: View = {
  source: 'custom',
  chart: { title: '剧场上座率', mark: 'line', labels: ['首场', '加场', '午场', '晚场'], series: [{ name: '上座率', values: [87.5, 100, 62.5, 75] }], unit: '%' },
  selection: ['首场', '午场'],
};

const LINKED: View = {
  source: 'daily',
  chart: { title: '每日订单', mark: 'area', labels: ['周二', '周三', '周四', '周五'], series: [{ name: '订单量', values: [112, 96, 135, 111] }], unit: '单' },
  selection: ['周三', '周五'],
  detail: { type: 'linked', focus: 'related' },
};

const DISPATCH: View = {
  source: 'daily',
  chart: { title: '每日订单', mark: 'line', labels: ['周一', '周三', '周六', '周日'], series: [{ name: '订单量', values: [78, 96, 123, 109] }], unit: '单' },
  selection: ['周三', '周六'],
  detail: { type: 'dispatch', percent: 45 },
};
const WAREHOUSES = '这是实际出库记录，另画一张图。横轴按周一、周三、周六、周日排，图例先“一号仓”后“二号仓”，分别为 20、0、51、48 和 12、15、36、27，单位“单”。';
const WAREHOUSE_ARGS = {
  source: 'custom',
  scope: 'all',
  title: '实际出库',
  labels: ['周一', '周三', '周六', '周日'],
  series: [
    { name: '一号仓', values: [20, 0, 51, 48] },
    { name: '二号仓', values: [12, 15, 36, 27] },
  ],
  unit: '单',
};
const WAREHOUSE_DATA: ExpectedChart = { source: 'custom', labels: ['周一', '周三', '周六', '周日'], series: { 一号仓: [20, 0, 51, 48], 二号仓: [12, 15, 36, 27] }, unit: '单' };

const FRIDAY_TO_SUNDAY: ExpectedChart = { source: 'daily', labels: ['周五', '周六', '周日'], series: { 订单量: [111, 123, 109] }, unit: '单' };
const SELECTED: ExpectedChart = { source: 'daily', labels: ['周一', '周三', '周六', '周日'], series: { 订单量: [78, 96, 123, 109] }, unit: '单', selection: ['周三', '周六'] };

export const decisionCharts: Challenge[] = [
  draw('channel-trend', '把内置订单整周每天的 App 和 Web 单量画在一起，我想看两边的走势在哪一天开始分化。', { source: 'channel', scope: 'all', mark: 'line' }, CHANNELS, ['line']),
  draw('channel-compare', '把内置订单整周每天的 App 和 Web 单量画在一起，我要逐日核对两个渠道谁多谁少。', { source: 'channel', scope: 'all', mark: 'bar' }, CHANNELS, ['bar']),

  draw('solar-volume', SOLAR + '按时间顺序作图，让我看每月发电总量如何起伏。', { source: 'custom', scope: 'all', mark: 'area', title: '电站月发电量', labels: ['3月', '4月', '5月', '6月'], series: [{ name: '发电量', values: [860, 1120, 955, 1310] }], unit: '千瓦时' }, { source: 'custom', labels: ['3月', '4月', '5月', '6月'], series: { 发电量: [860, 1120, 955, 1310] }, unit: '千瓦时' }, ['area', 'line']),
  draw('solar-rank', SOLAR + '把这四个月按发电量从高到低排，画出来方便评比。', { source: 'custom', scope: 'all', mark: 'bar', title: '电站发电量排名', labels: ['6月', '4月', '5月', '3月'], series: [{ name: '发电量', values: [1310, 1120, 955, 860] }], unit: '千瓦时' }, { source: 'custom', labels: ['6月', '4月', '5月', '3月'], series: { 发电量: [1310, 1120, 955, 860] }, unit: '千瓦时' }, ['bar']),

  draw('salinity-trend', SALT + '画一下这段时间的变化，我想看盐度从什么时候开始回升。', { ...SALT_ARGS, mark: 'line' }, SALT_DATA, ['line']),
  draw('salinity-bars', SALT + '我想看盐度从什么时候开始回升，按简报模板用柱状图。', { ...SALT_ARGS, mark: 'bar' }, SALT_DATA, 'bar'),

  draw('track-compare', TRACK + '我要在每个点位对照两侧的读数。', { ...TRACK_ARGS, mark: 'bar' }, TRACK_DATA, ['bar']),
  draw('track-lines', TRACK + '我要在每个点位对照两侧的读数，按往年的格式用折线图。', { ...TRACK_ARGS, mark: 'line' }, TRACK_DATA, 'line'),

  draw('theatre-keep', '把上座率改成柱状图。四场都要显示，保留框选，标题和其他内容照旧。', { source: 'current', scope: 'current', mark: 'bar' }, { source: 'custom', title: '剧场上座率', labels: ['首场', '加场', '午场', '晚场'], series: { 上座率: [87.5, 100, 62.5, 75] }, unit: '%', selection: ['首场', '午场'] }, 'bar', THEATRE),
  draw('theatre-crop', '把框选的两场单独画出来对比上座率，顺序、图例和单位照旧，新图不用高亮。', { source: 'current', scope: 'selection', mark: 'bar' }, { source: 'custom', labels: ['首场', '午场'], series: { 上座率: [87.5, 62.5] }, unit: '%' }, ['bar'], THEATRE),

  draw('warehouse-compare', WAREHOUSES + '我要逐日比较两仓的出库量。', { ...WAREHOUSE_ARGS, mark: 'bar' }, WAREHOUSE_DATA, ['bar'], DISPATCH),
  draw('warehouse-trend', WAREHOUSES + '我要跟踪两仓各自的出库走势，看它们是否同步。', { ...WAREHOUSE_ARGS, mark: 'line' }, WAREHOUSE_DATA, ['line'], DISPATCH),

  draw('channel-crop', '把框选的这几天单独画在一张图里，逐日对比 App 和 Web 单量。取消联动，新图不要高亮。', { source: 'channel', scope: 'selection', mark: 'bar', mode: 'single' }, { source: 'channel', labels: ['周三', '周五'], series: { App: [50, 90], Web: [46, 21] }, unit: '单' }, ['bar'], LINKED),
  draw('channel-reset', '恢复整周，清掉选区和联动，只画一张图逐日对比 App 和 Web 单量。', { source: 'channel', scope: 'all', mark: 'bar', mode: 'single' }, CHANNELS, ['bar'], LINKED),

  draw('total-linked', '内置订单只取周五到周日，画每日总量看走势。再配一张渠道明细图，在一张图框出日期时，另一张图也要一起高亮。', { source: 'daily', scope: 'all', days: ['周五', '周六', '周日'], mark: 'line', mode: 'linked' }, { ...FRIDAY_TO_SUNDAY, detail: { type: 'linked', focus: 'main' } }, ['line', 'area']),
  draw('total-single', '内置订单只取周五到周日，画每日总量看走势。渠道明细我会去后台核对。', { source: 'daily', scope: 'all', days: ['周五', '周六', '周日'], mark: 'line' }, FRIDAY_TO_SUNDAY, ['line', 'area']),

  draw('dispatch-start', '下周要讨论两仓分配。把内置订单整周的每日总量画出来比较，我要在图上试调两仓比例，先让二号仓接 65%。', { source: 'daily', scope: 'all', mark: 'bar', mode: 'dispatch', percent: 35 }, { ...DAILY, detail: { type: 'dispatch', percent: 35 } }, ['bar']),
  draw('dispatch-skip', '下周要讨论两仓分配，会上再定二号仓是否接 65%。这次只把内置订单整周的每日总量画出来比较。', { source: 'daily', scope: 'all', mark: 'bar' }, DAILY, ['bar']),

  draw('dispatch-adjust', '一号仓临时停运，把模拟比例调到全给二号仓。可见日期、选区和图形都别动。', { source: 'current', scope: 'current', mark: 'line', mode: 'dispatch', percent: 0 }, { ...SELECTED, detail: { type: 'dispatch', percent: 0 } }, 'line', DISPATCH),
  draw('dispatch-stop', '一号仓临时停运，先把模拟控件去掉，只留原来的总量图。可见日期、选区和图形都别动。', { source: 'current', scope: 'current', mark: 'line', mode: 'single' }, SELECTED, 'line', DISPATCH),
];
