import { isDeepStrictEqual as same } from 'node:util';

import { resolveRelation } from '../../playground/agent/src/relation.ts';
import { relationFigure } from '../../playground/agent/src/relation-figure.ts';
import { RELATION_SAMPLES } from '../../playground/agent/src/relation-samples.ts';
import { initialRelation, parseRelationTable } from '../../playground/agent/src/relation-table.ts';
import { RELATION_PATH, relationReply, relationRequest } from '../../playground/agent/src/relation-transport.ts';
import { evaluateChainSuite } from './chain-suite.ts';
import { runSuite } from './suite.ts';

import type { RelationAnswer } from '../../playground/agent/src/relation.ts';
import type { RelationTable } from '../../playground/agent/src/relation-table.ts';
import type { RelationPlan } from '../../playground/agent/src/relation-transport.ts';
import type { ChainTurn } from './chain-suite.ts';

interface Expected {
  plan: RelationPlan;
  r: number;
  groups?: number[];
  // 原始行号与该行的纵轴拟合值，缺测不会让后续记录重新编号。
  focus?: [number, number];
  phrase?: string;
}
type Task = { id: string; question: string } & (Expected | { reason: string });

// 固定预期由原表列和、平方和及交叉乘积和独立核算。评测时不以受测实现生成答案。
const energy = RELATION_SAMPLES.find((s) => s.id === 'energy')!.table;
const orders = RELATION_SAMPLES.find((s) => s.id === 'orders-weekly')!.table;
const lens = parseRelationTable('样本,焦距偏移,光斑宽度\n甲,-2,1\n乙,-1,2\n丙,,3\n丁,0,8\n戊,1,2\n己,2,1');
const sites: RelationPlan = { x: 'f3', y: 'f4', reading: 'groups', group: 'f2' };
const cold = { r: -0.802467705449, groups: [0.961458992091, 0.806887360462, 0.934269624283] };
const weekly: RelationPlan = { x: 'f2', y: 'f3', reading: 'overall' };
const payment: RelationPlan = { x: 'f2', y: 'f4', reading: 'overall' };
const chains: { table: RelationTable; start: RelationPlan; tasks: Task[] }[] = [
  {
    table: energy,
    start: sites,
    tasks: [
      { id: 'pooled', question: '不分站点，只看库外气温与日用电量的整体相关方向。', plan: { x: 'f3', y: 'f4', reading: 'overall' }, r: cold.r, phrase: '负相关' },
      { id: 'split', question: '按站点拆开比较，组内和整体方向一样吗？', plan: sites, ...cold, phrase: '相反' },
      { id: 'within', question: '哪个点偏离它自己站点的拟合线最多？', plan: { ...sites, reading: 'deviation' }, ...cold, focus: [23, 640.3861167685] },
      { id: 'swap-sites', question: '横纵轴交换一下，仍然查组内偏离最大的点。', plan: { x: 'f4', y: 'f3', group: 'f2', reading: 'deviation' }, ...cold, focus: [23, 25.6708825809] },
      { id: 'cause', question: '所以是用电量变化导致了气温变化吗？', reason: '无法判断因果' },
    ],
  },
  {
    table: energy,
    start: sites,
    tasks: [
      { id: 'openings', question: '只把横轴换成开门次数。', plan: { ...sites, x: 'f5' }, r: 0.02506345161, groups: [0.103346061558, 0.056659722681, 0.24715057746] },
      { id: 'global-gap', question: '哪条记录纵向偏离整体拟合线最远？', plan: { x: 'f5', y: 'f4', reading: 'deviation' }, r: 0.02506345161, focus: [5, 662.7683419042] },
      { id: 'filter', question: '只看开门超过 25 次的记录，重新拟合。', reason: '不支持筛选' },
    ],
  },
  {
    table: orders,
    start: weekly,
    tasks: [
      { id: 'income', question: '以线上订单为横轴，实收金额为纵轴，看看整体关系。', plan: payment, r: 0.993266896144, phrase: '正相关' },
      { id: 'swap-pay', question: '交换横纵轴。', plan: { x: 'f4', y: 'f2', reading: 'overall' }, r: 0.993266896144 },
      { id: 'week-gap', question: '哪一周偏离拟合线最远？', plan: { x: 'f4', y: 'f2', reading: 'deviation' }, r: 0.993266896144, focus: [6, 254.8516051376] },
      { id: 'missing-group', question: '按地区分组比较这两个指标。', reason: '类别字段' },
    ],
  },
  {
    table: lens,
    start: weekly,
    tasks: [
      { id: 'nonlinear', question: '看焦距偏移和光斑宽度的整体线性相关性。', plan: weekly, r: 0, phrase: '接近零' },
      { id: 'missing-row', question: '标出偏离整体拟合线最大的点。', plan: { ...weekly, reading: 'deviation' }, r: 0, focus: [4, 2.8] },
      { id: 'predict', question: '预测焦距偏移为 12 时光斑宽度是多少。', reason: '无法预测' },
    ],
  },
];

function near(value: number | null | undefined, expected: number) {
  return value != null && Math.abs(value - expected) < 1e-8;
}

function checkAnswer(task: Expected, table: RelationTable, answer: RelationAnswer) {
  const { plot, stats } = answer;
  const { x, y, group } = task.plan;
  const ix = Number(x.slice(1)) - 1;
  const iy = Number(y.slice(1)) - 1;
  const ig = group ? Number(group.slice(1)) - 1 : -1;
  const rows = table.rows.flatMap((row, i) => (row[ix] === null || row[iy] === null || row[ig] === null ? [] : [{ id: i + 1, x: row[ix], y: row[iy], label: table.labels[i], ...(group && { group: row[ig] }) }]));
  if (!same(plot.points, rows) || plot.x !== table.headers[ix] || plot.y !== table.headers[iy]) return 'records';
  if (stats.overall.n !== rows.length || !near(stats.overall.r, task.r)) return 'correlation';
  const groups = task.groups ?? [];
  const names = [...new Set(rows.map((row) => row.group))];
  if (stats.groups.length !== groups.length || groups.some((r, i) => !near(stats.groups[i].stats.r, r) || stats.groups[i].name !== names[i] || stats.groups[i].stats.n !== rows.filter((row) => row.group === names[i]).length)) return 'groups';
  if (task.phrase && !(answer.headline + ' ' + answer.detail).includes(task.phrase)) return 'readout';
  const focus = task.focus;
  if (focus ? plot.focus?.id !== focus[0] || !near(plot.focus.expected, focus[1]) : plot.focus !== undefined) return 'focus';
  const svg = relationFigure(plot, 760, false);
  if (
    /NaN|Infinity/.test(svg) ||
    !svg.includes('>' + plot.x + '</text>') ||
    !svg.includes('>' + plot.y + '</text>') ||
    !same(
      Array.from(svg.matchAll(/data-row="(\d+)"/g), (m) => Number(m[1])),
      rows.map((row) => row.id),
    )
  )
    return 'figure-rows';
  const lines = Array.from(svg.matchAll(/<line data-fit="(overall|group)"[^>]* x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g));
  if (
    lines.length !== 1 + groups.length ||
    [task.r, ...groups].some((r, i) => {
      const [, kind, a, b, c, d] = lines[i];
      return kind !== (i ? 'group' : 'overall') || !(Number(c) > Number(a)) || Math.sign(Number(b) - Number(d)) !== Math.sign(r);
    })
  )
    return 'figure-fits';
  if (!focus) return /data-focus=|data-deviation=/.test(svg) ? 'figure-focus' : undefined;
  const [id, expected] = focus;
  const point = plot.points.find((p) => p.id === id)!;
  const anchor = svg.match(/data-focus="(\d+)" cx="([^"]+)" cy="([^"]+)"/);
  const deviation = svg.match(/data-deviation="(\d+)" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
  if (!anchor || Number(anchor[1]) !== id || !svg.includes('data-row="' + id + '" cx="' + anchor[2] + '" cy="' + anchor[3] + '"') || !svg.includes(point.label) || !answer.headline.includes(point.label)) return 'figure-focus';
  if (!deviation || Number(deviation[1]) !== id || deviation[2] !== anchor[2] || deviation[3] !== anchor[3] || deviation[4] !== anchor[2] || Math.sign(Number(deviation[5]) - Number(deviation[3])) !== Math.sign(point.y - expected)) return 'figure-deviation';
  // 核对虚线末端是否落在对应组的拟合线上，避免组内偏差误连到整体线。
  const [, , left, top, right, bottom] = lines[point.group === undefined ? 0 : names.indexOf(point.group) + 1].map(Number);
  if (!near(Number(deviation[5]), top + ((bottom - top) * (Number(anchor[2]) - left)) / (right - left))) return 'figure-deviation';
}

function startChain({ table, start }: (typeof chains)[number]) {
  const { schema } = table;
  let actual = initialRelation(table);
  let expected = start;
  return (task: Task): ChainTurn<RelationPlan, RelationAnswer> => {
    const failure = same(actual, expected) ? undefined : 'context';
    if ('plan' in task) expected = task.plan;
    return {
      failure,
      request: () => relationRequest({ schema, question: task.question, context: actual }),
      read: (body) => relationReply(body, schema),
      checkPlan(plan) {
        if ('reason' in task || task.plan.reading !== plan.reading) return 'reading';
        if (plan.x !== task.plan.x || plan.y !== task.plan.y) return 'axes';
        if (plan.group !== task.plan.group) return 'group';
      },
      apply(plan) {
        const answer = resolveRelation(table, plan);
        actual = answer.plan;
        return answer;
      },
      check: (answer) => ('plan' in task ? checkAnswer(task, table, answer) : undefined),
    };
  };
}

export function evaluateRelation(args: string[]) {
  return evaluateChainSuite(args, { suite: 'relation', version: 1, path: RELATION_PATH, source: import.meta.url, data: [energy, orders, lens], chains, start: startChain });
}

if (import.meta.main) await runSuite(evaluateRelation);
