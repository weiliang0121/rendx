import { isDeepStrictEqual as same } from 'node:util';

import { initialComposition, resolveComposition } from '../../playground/agent/src/composition.ts';
import { COMPOSITION_SAMPLES, parseCompositionTable } from '../../playground/agent/src/composition-samples.ts';
import { COMPOSITION_PATH, compositionReply, compositionRequest } from '../../playground/agent/src/composition-transport.ts';
import { evaluateChainSuite } from './chain-suite.ts';
import { runSuite } from './suite.ts';

import type { CompositionTable } from '../../playground/agent/src/composition-stats.ts';
import type { CompositionPlan, CompositionContext } from '../../playground/agent/src/composition-transport.ts';
import type { ChainTurn } from './chain-suite.ts';

interface Expected {
  plan: CompositionPlan;
  focus: number;
  winners?: number[];
  hits?: number[];
}

type Task = { id: string; question: string } & (Expected | { reason: string });
interface Chain {
  table: CompositionTable;
  start: CompositionContext;
  tasks: Task[];
}

const power = COMPOSITION_SAMPLES.find((s) => s.id === 'power')!.table;
const weekly = COMPOSITION_SAMPLES.find((s) => s.id === 'orders-weekly')!.table;
const bookstore = parseCompositionTable('批次,教材,文具,图书\n预热,60,30,10\n开学,23,60,17\n节前,50,30,20\n节后,45,10,5');
const energy = { from: 26, to: 27 };
const seasons = { from: 2, to: 3 };
const chains: Chain[] = [
  {
    table: power,
    start: { ...energy, reading: 'shift', focus: 0 },
    tasks: [
      { id: 'share', question: '按相差的百分点绝对值比较，哪个分项的占比变化最大？', plan: { ...energy, reading: 'shift' }, focus: 0, winners: [0] },
      { id: 'driver', question: '它的占比上升，是自身用电量增多，还是其余分项合计缩小了？', plan: { ...energy, reading: 'part', part: 0 }, focus: 0 },
      { id: 'volume', question: '改看原值，不看占比，哪个分项的用电量变化绝对值最大？', plan: { ...energy, reading: 'volume' }, focus: 1, winners: [1] },
      { id: 'refer', question: '那它的占比变化了多少？', plan: { ...energy, reading: 'part', part: 1 }, focus: 1 },
      { id: 'cause', question: '能确定是设备坏了导致用电量变化吗？', reason: '无法判断原因' },
    ],
  },
  {
    table: power,
    start: { ...energy, reading: 'shift', focus: 0 },
    tasks: [
      { id: 'lighting', question: '看看照明这两期的占比和原值怎么变了。', plan: { ...energy, reading: 'part', part: 2 }, focus: 2 },
      { id: 'weekday', question: '制冷的占比峰值在多个完整周中反复出现在哪个星期几？', plan: { ...energy, reading: 'repeat', part: 0 }, focus: 0, hits: [6, 13, 20, 27] },
      { id: 'period', question: '这足以证明存在固定的七天周期吗？', reason: '固定周期' },
      { id: 'date', question: '对比 6 月 3 日和 6 月 9 日，哪个分项占比降得最多？', reason: '选择日期' },
    ],
  },
  {
    table: weekly,
    start: { from: 10, to: 11, reading: 'shift', focus: 0 },
    tasks: [
      { id: 'ends', question: '从首期到末期，哪个渠道占比上升最多？', plan: { from: 0, to: 11, reading: 'gain' }, focus: 1, winners: [1] },
      { id: 'numbered', question: '看第 4 期，以第 2 期为参照，哪个渠道占比下降最多？', plan: { from: 1, to: 3, reading: 'loss' }, focus: 0, winners: [0] },
      { id: 'previous', question: '本期和上一期比呢？仍看占比降得最多的渠道。', plan: { from: 2, to: 3, reading: 'loss' }, focus: 0, winners: [0] },
    ],
  },
  {
    table: bookstore,
    start: { ...seasons, reading: 'shift', focus: 0 },
    tasks: [
      { id: 'largest', question: '本期哪个分项份额最大？', plan: { ...seasons, reading: 'largest' }, focus: 0, winners: [0] },
      { id: 'swap', question: '把参照期和本期互换，哪项份额上升最多？', plan: { from: 3, to: 2, reading: 'gain' }, focus: 1, winners: [1] },
      { id: 'next', question: '再用下一期和本期比，哪一项的占比涨得最多？', plan: { ...seasons, reading: 'gain' }, focus: 0, winners: [0] },
    ],
  },
];

// 名次和重点预先独立指定。原值、其余项合计及百分点从原表直接算，避免与被测的统计函数共享判分逻辑。
function check(task: Expected, table: CompositionTable, answer: ReturnType<typeof resolveComposition>) {
  const { plan, plot, parts, winners, context } = answer;
  const { from, to, reading } = task.plan;
  if (!same(plan, task.plan) || !same(context, { from, to, reading, focus: task.focus }) || plot.from !== from || plot.to !== to || plot.focus !== task.focus) return 'selection';
  if (task.winners && !same(winners, task.winners)) return 'ranking';
  if (task.hits && !same(plot.hits, task.hits)) return 'weekly-peaks';
  const a = table.periods[from].values as number[];
  const b = table.periods[to].values as number[];
  const sum = (values: number[]) => values.reduce((s, n) => s + n, 0);
  const before = sum(a),
    after = sum(b);
  const near = (x: number, y: number) => Math.abs(x - y) < 1e-9;
  if (!same(plot.fields, table.fields) || plot.frames[from].total !== before || plot.frames[to].total !== after || parts.length !== a.length) return 'totals';
  for (const [i, x] of a.entries()) {
    const p = parts[i];
    if (p.index !== i || p.before !== x || p.after !== b[i] || p.delta !== b[i] - x || p.othersBefore !== before - x || p.othersAfter !== after - b[i]) return 'values';
    const left = (x * 100) / before,
      right = (b[i] * 100) / after;
    if (!near(p.beforeShare, left) || !near(p.afterShare, right) || !near(p.points, right - left) || !near(plot.frames[from].shares?.[i] ?? NaN, left) || !near(plot.frames[to].shares?.[i] ?? NaN, right)) return 'shares';
  }
}

function startChain({ table, start }: Chain) {
  const schema = { fields: table.fields, count: table.periods.length };
  let actual = resolveComposition(table, initialComposition(table)).context;
  let expected = start;
  return (task: Task): ChainTurn<CompositionPlan, ReturnType<typeof resolveComposition>> => {
    const request = compositionRequest({ schema, context: actual, question: task.question });
    const failure = same(actual, expected) ? undefined : 'context';
    if ('plan' in task) expected = { from: task.plan.from, to: task.plan.to, reading: task.plan.reading, focus: task.focus };
    return {
      failure,
      request: () => request,
      read: (body) => compositionReply(body, schema),
      checkPlan(plan) {
        if ('reason' in task || task.plan.reading !== plan.reading) return 'reading';
        if (task.plan.from !== plan.from || task.plan.to !== plan.to) return 'periods';
        if (task.plan.part !== plan.part) return 'part';
      },
      apply(plan) {
        const result = resolveComposition(table, plan, actual.focus);
        actual = result.context;
        return result;
      },
      check: (answer) => ('plan' in task ? check(task, table, answer) : undefined),
    };
  };
}

export function evaluateComposition(args: string[]) {
  return evaluateChainSuite(args, { suite: 'composition', version: 1, deepseekOnly: true, path: COMPOSITION_PATH, source: import.meta.url, data: [power, weekly, bookstore], chains, start: startChain });
}

if (import.meta.main) await runSuite(evaluateComposition);
