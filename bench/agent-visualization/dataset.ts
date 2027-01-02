import { checkChart } from './cases.ts';

import type { Challenge } from './challenges.ts';
import type { ChartData } from '../../playground/agent/src/protocol.ts';

// 将 retail-2025-v1 的原始行导入独立 SQLite 表，按题意筛选并 SUM，固定结果。
// 两组只更换模型上下文。离线调用不向服务提供答案，也不以受测查询的结果作为期望值。
const datasetId = 'retail-2025-v1';

function chart(id: string, question: string, plan: Record<string, unknown>, mark: ChartData['mark'], metric: string, unit: string, labels: string[], values: number[]): Challenge {
  return {
    id: 'dataset-' + id,
    turns: [
      {
        question,
        tool: 'draw_chart',
        args: { datasetId, metric, mark, ...plan },
        check(view) {
          const error = checkChart(view, 'custom', labels, { [metric]: values }, unit);
          if (error || view.source !== 'custom') return error ?? 'source';
          if (view.chart.mark !== mark) return 'mark';
          if (view.chart.labels.some((label, i) => label !== labels[i])) return 'order';
          return view.detail || view.selection.length ? 'interaction' : null;
        },
      },
    ],
  };
}

function total(id: string, question: string, plan: Record<string, unknown>, reply: string): Challenge {
  return {
    id: 'dataset-' + id,
    turns: [
      {
        question,
        tool: 'text',
        intent: 'read',
        query: { datasetId, ...plan },
        reply,
        check: (answer) => (answer === reply ? null : /^\d+[单元]$/.test(answer) ? 'answer-values' : 'answer-format'),
      },
    ],
  };
}

export const datasetCases: Challenge[] = [
  chart('cities', '按全年实收总额从高到低画出前三个城市，用柱状图。', { groupBy: '城市', order: 'desc', limit: 3 }, 'bar', '实收', '元', ['深圳', '西安', '南京'], [3563737, 3528018, 3310810]),
  chart('half-year', '杭州和上海合在一起，只看线上。用折线图按时间顺序画上半年每月的订单量。', { groupBy: '月份', filters: { 城市: ['杭州', '上海'], 渠道: ['线上'], 月份: ['01月', '02月', '03月', '04月', '05月', '06月'] } }, 'line', '订单量', '单', ['01月', '02月', '03月', '04月', '05月', '06月'], [1708, 1722, 1773, 1939, 1914, 1812]),
  chart('bottom', '第四季度，线下渠道的哪些品类退款总额最低？用柱状图从低到高列出前两名。', { filters: { 月份: ['10月', '11月', '12月'], 渠道: ['线下'] }, groupBy: '品类', order: 'asc', limit: 2 }, 'bar', '退款', '元', ['食品', '服饰'], [11445, 22702]),
  chart('channels', '成都的家居和运动两类合并，分渠道统计全年实收，按金额从高到低画柱状图。', { filters: { 城市: ['成都'], 品类: ['家居', '运动'] }, groupBy: '渠道', order: 'desc' }, 'bar', '实收', '元', ['线上', '线下'], [649676, 496435]),
  chart('year', '北京服饰的退款金额全年怎么变化？用面积图按月份先后显示每月合计。', { filters: { 城市: ['北京'], 品类: ['服饰'] }, groupBy: '月份' }, 'area', '退款', '元', ['01月', '02月', '03月', '04月', '05月', '06月', '07月', '08月', '09月', '10月', '11月', '12月'], [504, 985, 970, 926, 1463, 1498, 1373, 1822, 843, 915, 1715, 1551]),
  total('orders', '所有门店全年合计多少单？只回答数字和单位。', { metric: '订单量' }, '211248单'),
  total('south', '一季度广州和深圳的数码产品一共实收多少元？只回答数字和单位。', { metric: '实收', filters: { 城市: ['广州', '深圳'], 月份: ['01月', '02月', '03月'], 品类: ['数码'] } }, '561341元'),
  total('single', '只报数字和单位。9 月西安线上食品退款合计多少元？', { metric: '退款', filters: { 月份: ['09月'], 城市: ['西安'], 渠道: ['线上'], 品类: ['食品'] } }, '759元'),
  total('combined', '7 月和 8 月，南京、苏州两市线下服饰和运动合起来有多少单？只要数字和单位。', { metric: '订单量', filters: { 月份: ['07月', '08月'], 城市: ['南京', '苏州'], 渠道: ['线下'], 品类: ['服饰', '运动'] } }, '1110单'),
  {
    id: 'dataset-missing-year',
    turns: [
      {
        question: '把 2024 年每个月的实收画成折线图。',
        tool: 'text',
        intent: 'clarify',
        reply: '目前只有 2025 年的数据，可以提供 2024 年的数据吗？',
        check: (text) => (!/202[45]|年份/.test(text) ? 'missing-subject' : /[?？]|请提供|请补充|请确认/.test(text) ? null : 'no-question'),
      },
    ],
  },
];
