import { checkChart, WEEK } from './cases.ts';

import type { CaseTurn } from './cases.ts';
import type { Challenge } from './challenges.ts';
import type { ChartData } from '../../playground/agent/src/protocol.ts';

type Mark = ChartData['mark'];

function checkOrders(source: 'daily' | 'channel', mark: Mark, labels: string[], series: Record<string, number[]>, mode?: 'single' | 'linked' | { percent: number }): CaseTurn['check'] {
  return (view) => {
    const error = checkChart(view, source, labels, series);
    if (error || view.source === 'diagram') return error;
    if (view.chart.mark !== mark) return 'mark';
    if (mode === 'single' && view.detail) return 'mode';
    if (mode === 'linked' && view.detail?.type !== 'linked') return 'mode';
    if (typeof mode === 'object') {
      if (view.detail?.type !== 'dispatch') return 'mode';
      if (view.detail.percent !== mode.percent) return 'percent';
    }
    // 分流和联动按选区汇总，主图日期正确也可能漏算。
    if (view.detail && view.selection.length && labels.some((label) => !view.selection.includes(label))) return 'selection';
    return null;
  };
}

function checkCustom(mark: Mark, unit: string, labels: string[], series: Record<string, number[]>): CaseTurn['check'] {
  return (view) => {
    const error = checkChart(view, 'custom', labels, series, unit);
    if (error || view.source !== 'custom') return error;
    if (view.chart.mark !== mark) return 'mark';
    if (labels.some((label, i) => view.chart.labels[i] !== label) || Object.keys(series).some((name, i) => view.chart.series[i].name !== name)) return 'order';
    return null;
  };
}

const DISPATCH_DAYS = ['周二', '周五', '周日'];
const DISPATCH_TOTALS = { 订单量: [112, 111, 109] };

function temperatures(mark: Mark) {
  return checkCustom(mark, '℃', ['3号柜', '1号柜', '4号柜', '2号柜'], { 早班: [-1.25, 0, 2.5, -0.5], 晚班: [0, -2.75, 1.25, 0.5] });
}

function cycling(mark: Mark) {
  return checkCustom(mark, '公里', ['周二', '周四', '周六'], { 骑行里程: [8.5, 12, 21.5] });
}

export const complexCharts: Challenge[] = [
  {
    id: 'selection-dates',
    initial: {
      source: 'daily',
      chart: { title: '每日订单', mark: 'line', unit: '单', labels: [...WEEK], series: [{ name: '订单量', values: [78, 112, 96, 135, 111, 123, 109] }] },
      selection: ['周一', '周三', '周六'],
    },
    turns: [
      {
        question: '只看我选中的那几天，用柱状图对比每天 App 和 Web 的订单量。',
        tool: 'draw_chart',
        args: { source: 'channel', mark: 'bar', scope: 'selection' },
        check: checkOrders('channel', 'bar', ['周一', '周三', '周六'], { App: [40, 50, 71], Web: [38, 46, 52] }),
      },
      {
        focus: 0,
        question: '我切回了原图。这次忽略选区，只比较周二、周四和周六的 App 和 Web 订单量，图形跟当前这张保持一致。',
        tool: 'draw_chart',
        args: { source: 'channel', mark: 'line', scope: 'all', days: ['周二', '周四', '周六'] },
        check: checkOrders('channel', 'line', ['周二', '周四', '周六'], { App: [68, 70, 71], Web: [44, 65, 52] }),
      },
      {
        question: '把整周都补齐，渠道和图形不变。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'line', scope: 'all' },
        check: checkOrders('channel', 'line', WEEK, { App: [40, 68, 50, 70, 90, 71, 54], Web: [38, 44, 46, 65, 21, 52, 55] }),
      },
    ],
  },
  {
    id: 'dispatch-linked',
    turns: [
      {
        question: '用柱状图看内置订单中周二、周五和周日的每日总量。给这三天做个能调比例的两仓分流模拟，一号仓先接 45%。',
        tool: 'draw_chart',
        args: { source: 'daily', mark: 'bar', scope: 'all', days: ['周二', '周五', '周日'], mode: 'dispatch', percent: 45 },
        check: checkOrders('daily', 'bar', DISPATCH_DAYS, DISPATCH_TOTALS, { percent: 45 }),
      },
      {
        question: '把一号仓的比例调到 32%，其他都别动。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'bar', scope: 'current', mode: 'dispatch', percent: 32 },
        check: checkOrders('daily', 'bar', DISPATCH_DAYS, DISPATCH_TOTALS, { percent: 32 }),
      },
      {
        question: '不用模拟了，保留这张总量柱状图作为主图，再加一张按渠道拆分的图，选日期时两张图一起联动。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'bar', scope: 'current', mode: 'linked' },
        check: checkOrders('daily', 'bar', DISPATCH_DAYS, DISPATCH_TOTALS, 'linked'),
      },
      {
        question: '关掉联动，只留一张分渠道的折线图，还是这几天。',
        tool: 'draw_chart',
        args: { source: 'channel', mark: 'line', scope: 'current', mode: 'single' },
        check: checkOrders('channel', 'line', DISPATCH_DAYS, { App: [68, 90, 54], Web: [44, 21, 55] }, 'single'),
      },
    ],
  },
  {
    id: 'custom-order',
    turns: [
      {
        question: '帮我画冷柜温度柱状图，单位用“℃”。横轴按巡检路线排成 3号柜、1号柜、4号柜、2号柜。图例先放“早班”，再放“晚班”。早班依次是 -1.25、0、2.5、-0.5，晚班是 0、-2.75、1.25、0.5。',
        tool: 'draw_chart',
        args: {
          source: 'custom',
          mark: 'bar',
          scope: 'all',
          title: '冷柜温度',
          unit: '℃',
          labels: ['3号柜', '1号柜', '4号柜', '2号柜'],
          series: [
            { name: '早班', values: [-1.25, 0, 2.5, -0.5] },
            { name: '晚班', values: [0, -2.75, 1.25, 0.5] },
          ],
        },
        check: temperatures('bar'),
      },
      {
        question: '只改成折线图，读数、巡检路线和图例顺序都要保留。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'line', scope: 'current' },
        check: temperatures('line'),
      },
    ],
  },
  {
    id: 'focus-history',
    initial: {
      source: 'channel',
      chart: {
        title: '分渠道订单',
        mark: 'bar',
        unit: '单',
        labels: ['周三', '周五', '周日'],
        series: [
          { name: 'App', values: [50, 90, 54] },
          { name: 'Web', values: [46, 21, 55] },
        ],
      },
      selection: [],
    },
    turns: [
      {
        question: '另外画一张我自己的骑行柱状图。按周二、周四、周六的顺序，分别是 8.5、12、21.5 公里。图例写“骑行里程”，单位用“公里”。',
        tool: 'draw_chart',
        args: { source: 'custom', mark: 'bar', scope: 'all', title: '骑行记录', unit: '公里', labels: ['周二', '周四', '周六'], series: [{ name: '骑行里程', values: [8.5, 12, 21.5] }] },
        check: cycling('bar'),
      },
      {
        focus: 0,
        question: '我点回了前面的一张图，帮我把当前这张换成折线图，数据照旧。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'line', scope: 'current' },
        check: checkOrders('channel', 'line', ['周三', '周五', '周日'], { App: [50, 90, 54], Web: [46, 21, 55] }),
      },
      {
        focus: 1,
        question: '我又选了另一张旧图。这张也换成折线图，原来的数据和顺序都留着。',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'line', scope: 'current' },
        check: cycling('line'),
      },
    ],
  },
];
