import { checkChart, selectedOrders as daily, WEEK } from './cases.ts';

import type { Challenge, TextTurn } from './challenges.ts';
import type { CaseTurn } from './cases.ts';

// 文字题要求点出具体缺口并向用户索取信息。这里只做可复现的筛查，实测仍需抽查语义。
function clarify(question: string, reply: string, missing: RegExp): TextTurn {
  return {
    tool: 'text',
    intent: 'clarify',
    question,
    reply,
    check(text) {
      if (!missing.test(text)) return 'missing-subject';
      return /[?？]|请.{0,8}(提供|告知|确认|补充|选择|给出|说明)|需要.{0,8}(提供|补充|确认|知道)/s.test(text) ? null : 'no-question';
    },
  };
}

function readPair(question: string, first: number, second: number): TextTurn {
  return {
    tool: 'text',
    intent: 'read',
    question,
    reply: first + '，' + second,
    check(text) {
      const pair = text.trim().match(/^(\d+)\s*[,，]\s*(\d+)[。.]?$/);
      if (!pair) return 'answer-format';
      return Number(pair[1]) === first && Number(pair[2]) === second ? null : 'answer-values';
    },
  };
}

function compare(question: string, metric: string, unit: string, labels: string[], values: number[]): CaseTurn {
  return {
    tool: 'draw_chart',
    question,
    args: { source: 'custom', scope: 'all', mark: 'bar', title: metric + '对比', labels, unit, series: [{ name: metric, values }] },
    check(view) {
      const error = checkChart(view, 'custom', labels, { [metric]: values }, unit);
      if (error || view.source === 'diagram') return error;
      if (view.chart.mark !== 'bar') return 'mark';
      return view.chart.labels.some((label, i) => label !== labels[i]) ? 'order' : null;
    },
  };
}

const dispatch = { ...daily, selection: ['周三', '周五'], detail: { type: 'dispatch' as const, percent: 37 } };

export const conversation: Challenge[] = [
  {
    id: 'missing-value',
    turns: [clarify('东店到货 18 箱，西店还没上报，南店 7 箱。请按这个顺序画三家店的对比柱状图，系列名叫到货量，单位箱。不能漏掉一家，也不要估算。', '请补充西店的到货量，是多少箱？', /西店|西边|未上报/), compare('刚确认西店是 0 箱。现在按原来的要求画吧。', '到货量', '箱', ['东店', '西店', '南店'], [18, 0, 7])],
  },
  {
    id: 'conversion',
    turns: [clarify('甲仓有 3 箱，乙仓有 29 件。按甲仓、乙仓的顺序画两根柱子，比较库存。系列名用库存，单位统一成件。', '每箱有多少件？', /每箱|一箱|1\s*箱|箱.{0,6}件|换算|包装规格/), compare('每箱 12 件，画吧。', '库存', '件', ['甲仓', '乙仓'], [36, 29])],
  },
  {
    id: 'unknown-metric',
    initial: daily,
    turns: [clarify('把框选日期里每天的退款金额按渠道拆开画，单位元。', '当前只有订单量，请提供这些日期按渠道拆分的退款金额。', /退款|退单金额/)],
  },
  {
    id: 'branch-choice',
    initial: {
      source: 'diagram',
      diagram: {
        title: '发货审核',
        kind: 'flowchart',
        nodes: [
          { id: 'check', label: '审核服务' },
          { id: 'ship', label: '仓库' },
          { id: 'notify', label: '通知服务' },
        ],
        edges: [
          { from: 'check', to: 'ship', label: '通过' },
          { from: 'check', to: 'notify', label: '驳回' },
        ],
      },
    },
    turns: [clarify('把这个流程换成一次具体请求的时序图，只走其中一条分支。', '要展示通过还是驳回的路径？', /通过|驳回|哪.{0,3}(分支|路径|路线)|成功|失败/)],
  },
  {
    id: 'channel-read',
    initial: { ...daily, selection: ['周二', '周五'] },
    turns: [readPair('只统计我框选的日期，App 和 Web 分别有多少单？按这个顺序只回复两个逗号隔开的阿拉伯数字，不要画图。', 158, 65)],
  },
  {
    id: 'dispatch-read',
    initial: dispatch,
    turns: [
      readPair('现在选中的这几天，一号仓和二号仓各分到几单？按这个顺序只回复两个逗号隔开的阿拉伯数字，不要改图。', 77, 130),
      {
        tool: 'draw_chart',
        question: '把一号仓调到 80%，还要能拖。保留原图的七天、选区和图形。',
        args: { source: 'current', scope: 'current', mark: 'area', mode: 'dispatch', percent: 80 },
        check(view) {
          if (view.source !== 'daily' || view.detail?.type !== 'dispatch') return 'mode';
          if (view.detail.percent !== 80) return 'percent';
          if (view.chart.mark !== 'area') return 'mark';
          if (view.selection.length !== 2 || !dispatch.selection.every((day) => view.selection.includes(day))) return 'selection';
          return checkChart(view, 'daily', WEEK, { 订单量: [78, 112, 96, 135, 111, 123, 109] });
        },
      },
    ],
  },
];
