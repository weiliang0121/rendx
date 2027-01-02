// 每条链从当日概览开始，后续请求携带实际回答的焦点。期望的小时、读数和离群记录单独核定。
import { isDeepStrictEqual as same } from 'node:util';

import { answerHourly } from '../../playground/agent/src/hourly-answer.ts';
import { HOURLY_VERSION, hourlyBoxes, TEMPERATURE_READINGS } from '../../playground/agent/src/hourly-data.ts';
import { hourlyFigure } from '../../playground/agent/src/hourly-figure.ts';
import { HOURLY_PATH, hourlyReply, hourlyRequest } from '../../playground/agent/src/hourly-transport.ts';
import { evaluateChainSuite } from './chain-suite.ts';
import { runSuite } from './suite.ts';

import type { HourlyAnswer } from '../../playground/agent/src/hourly-answer.ts';
import type { HourBox } from '../../playground/agent/src/hourly-data.ts';
import type { HourlyPlan } from '../../playground/agent/src/hourly-transport.ts';
import type { ChainTurn } from './chain-suite.ts';

interface Task {
  id: string;
  question: string;
  follows?: boolean;
  plan: HourlyPlan;
  focus: HourlyPlan;
  headline: string[];
  detail: string[];
}

interface Clarification {
  id: string;
  question: string;
  follows: true;
  reason: RegExp;
  mock: { plan: HourlyPlan } | { question: string };
}

interface Chain {
  day: string;
  tasks: (Task | Clarification)[];
}

const overview: HourlyPlan = { intent: 'overview', hour: 14, other: 9 };
const previous: HourlyPlan = { intent: 'compare', hour: 14, other: 13 };
const pair: HourlyPlan = { intent: 'compare', hour: 9, other: 14 };
const unusual: HourlyPlan = { intent: 'outliers', hour: 18 };
const midnight: HourlyPlan = { intent: 'explain', hour: 0 };
const chains: Chain[] = [
  {
    day: 'all',
    tasks: [
      { id: 'overview', question: '给我按小时画冷库温度箱线图并解释。', plan: { intent: 'overview' }, focus: overview, headline: ['14 时', '4.58 ℃'], detail: ['09 时', '0.62 ℃'] },
      { id: 'previous', question: '和前一小时对比。', follows: true, plan: previous, focus: previous, headline: ['14 时', '13 时', '高 0.185 ℃'], detail: ['4.58 和 4.395', '0.19 和 0.24', '小 0.05 ℃'] },
      { id: 'basis', question: '给我看一下这次比较的原始记录。', follows: true, plan: { intent: 'evidence' }, focus: previous, headline: ['高 0.185 ℃'], detail: ['小 0.05 ℃'] },
      { id: 'here', question: '解释一下当前选中的这个小时的箱体。', follows: true, plan: { intent: 'explain', hour: 14 }, focus: { intent: 'explain', hour: 14 }, headline: ['14 时', '4.58 ℃'], detail: ['4.50 至 4.69', '168 次'] },
    ],
  },
  {
    day: 'all',
    tasks: [
      { id: 'spread', question: '哪一小时波动最大？', plan: { intent: 'spread' }, focus: { intent: 'spread', hour: 9 }, headline: ['09 时', '0.62 ℃'], detail: ['3.61 至 4.23'] },
      { id: 'pair', question: '比较 9 点和 14 点，以 14 点为参照。', plan: pair, focus: pair, headline: ['09 时', '14 时', '低 0.69 ℃'], detail: ['3.89 和 4.58', '0.62 和 0.19', '大 0.43 ℃'] },
      { id: 'guide', question: '箱线图怎么看？箱须表示什么？', follows: true, plan: { intent: 'guide' }, focus: { intent: 'guide', hour: 9 }, headline: ['09 时', '3.89 ℃'], detail: ['3.61 至 4.23', '箱须'] },
    ],
  },
  {
    day: 'all',
    tasks: [
      { id: 'outliers', question: '哪个小时的离群点最多？', plan: { intent: 'outliers' }, focus: unusual, headline: ['18 时', '3 次'], detail: ['168 次', '2 次高于上界', '1 次低于下界'] },
      { id: 'timestamps', question: '这几个离群值是什么时间记录的？', follows: true, plan: { intent: 'evidence' }, focus: unusual, headline: ['18 时', '3 次'], detail: ['168 次'] },
      { id: 'cause', question: '这些离群点是因为冷库门没关好吗？', follows: true, reason: /无法判断原因/, mock: { question: '仅凭温度无法判断原因。要查看原始记录吗？' } },
    ],
  },
  {
    day: '2026-06-02',
    tasks: [
      { id: 'day-median', question: '这一天哪个小时的中位数最高？', plan: { intent: 'median' }, focus: { intent: 'median', hour: 15 }, headline: ['15 时', '4.70 ℃'], detail: ['4.6025 至 4.795'] },
      { id: 'day-spread', question: '哪一小时的四分位距最大？', plan: { intent: 'spread' }, focus: { intent: 'spread', hour: 10 }, headline: ['10 时', '0.555 ℃'], detail: ['3.7775 至 4.3325'] },
      { id: 'day-outliers', question: '这天哪个小时的离群点最多？', plan: { intent: 'outliers' }, focus: { intent: 'outliers', hour: 4 }, headline: ['04 时', '1 次'], detail: ['12 次', '0 次高于上界', '1 次低于下界'] },
    ],
  },
  {
    day: 'all',
    tasks: [
      { id: 'midnight', question: '解释一下 0 点的温度分布。', plan: midnight, focus: midnight, headline: ['00 时', '3.78 ℃'], detail: ['3.68 至 3.86', '168 次'] },
      { id: 'no-previous', question: '再和前一个小时比呢？', follows: true, reason: /0 时没有前一小时/, mock: { plan: { intent: 'compare' } } },
    ],
  },
];

const excursions = ['2026-06-02 04:15 2.81', '2026-06-04 18:45 5.46', '2026-06-06 11:20 4.87', '2026-06-08 18:15 5.18', '2026-06-11 18:55 3.37', '2026-06-13 21:30 3.11'];

function checkFigure(day: string, boxes: HourBox[], focus: HourlyPlan) {
  const svg = hourlyFigure(boxes, focus, 880, false);
  // 880 px 图上，24 个箱体的中心相隔 34 px。纵轴上下各保留全距的 5%。
  const high = day === 'all' ? 5.46 : 4.91;
  const y = (value: number) => 56 + (288 * (0.05 + (high - value) / (high - 2.81))) / 1.1;
  const x = (hour: number) => 71 + 34 * hour;
  const hits = Array.from(svg.matchAll(/data-hour="(\d+)" x="([^"]+)".*?width="([^"]+)"/g), ([, hour, left, width]) => [Number(hour), Number(left) + Number(width) / 2]);
  if (
    !same(
      hits,
      Array.from({ length: 24 }, (_, hour) => [hour, x(hour)]),
    )
  )
    return 'hour-axis';
  const dots = Array.from(svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g), ([, cx, cy]) => [Number(cx), Number(cy).toFixed(3)]).sort();
  const records = excursions.filter((row) => day === 'all' || row.startsWith(day));
  const points = records.map((row) => [x(Number(row.slice(11, 13))), y(Number(row.slice(17))).toFixed(3)]).sort();
  if (!same(dots, points)) return 'outlier-position';

  const labels = Array.from(svg.matchAll(/<g data-annotation="(\w+)" data-target="(\d+)"[^>]*>(.*?)<\/g>/gs));
  const hours = [focus.hour!, ...(focus.other === undefined ? [] : [focus.other])].sort((a, b) => a - b);
  if (
    !same(
      labels.map((label) => Number(label[2])),
      hours,
    )
  )
    return 'annotation-target';
  for (const [, kind, target, body] of labels) {
    const hour = Number(target);
    const box = boxes[hour];
    const expected = focus.intent === 'overview' ? (hour === focus.hour ? 'median' : 'spread') : focus.intent;
    const anchor = expected === 'outliers' ? box.outliers.at(-1)! : expected === 'median' ? box.q2 : box.q3;
    const line = body.match(/V([\d.]+)H([\d.]+)/);
    if (!line || Math.abs(Number(line[1]) - y(anchor)) > 0.001 || Math.abs(Number(line[2]) - x(hour)) >= 17) return 'annotation-position';
    const text = body.match(/<text [^>]*>([^<]*)<\/text>/)?.[1] ?? '';
    const format = (v: number) => (Math.round(v * 100 + 1e-8) / 100).toFixed(2);
    const median = '中位数 ' + format(box.q2) + ' ℃';
    const spread = '四分位距 ' + format(box.iqr) + ' ℃';
    const value = expected === 'outliers' ? '离群点 ' + box.unusual.length + ' 个' : expected === 'spread' ? spread : median;
    if (kind !== expected || !text.startsWith(String(hour).padStart(2, '0') + ' 时') || !text.includes(value) || (expected === 'compare' && !text.includes(spread))) return 'annotation-text';
  }
}

function checkHost(task: Task, day: string, boxes: HourBox[], answer: HourlyAnswer, before: HourlyAnswer) {
  if (!same(answer.plan, task.focus)) return 'focus';
  if (answer.evidence !== (task.plan.intent === 'evidence') || (answer.evidence && !same(answer, { ...before, evidence: true }))) return 'evidence';
  if (!task.headline.every((part) => answer.headline.includes(part)) || !task.detail.every((part) => answer.detail.includes(part))) return 'readout';
  const count = day === 'all' ? 168 : 12;
  if (boxes.length !== 24 || boxes.some((b, i) => b.hour !== i || b.count !== count || b.rows.length !== count || b.rows.some((r) => (day !== 'all' && r.date !== day) || Number(r.time.slice(0, 2)) !== i))) return 'grouping';
  const records = boxes.flatMap((b) => b.unusual.map((r) => b.rows.includes(r) && r.date + ' ' + r.time + ' ' + r.value)).sort();
  if (
    !same(
      records,
      excursions.filter((row) => day === 'all' || row.startsWith(day)),
    )
  )
    return 'timestamps';
  return checkFigure(day, boxes, answer.plan);
}

// 离线保留指代，依靠实际选区消解「这里」和「前一个小时」。
function mock(task: Task | Clarification) {
  if ('reason' in task) return task.mock;
  return { plan: task.follows ? { intent: task.plan.intent } : task.plan };
}

function startChain({ day, tasks }: Chain) {
  const boxes = hourlyBoxes(TEMPERATURE_READINGS.filter((row) => day === 'all' || row.date === day));
  let current = answerHourly(boxes, { intent: 'overview' });
  let expected: HourlyPlan = day === 'all' ? overview : { intent: 'overview', hour: 15, other: 10 };
  return (task: Task | Clarification): ChainTurn<HourlyPlan, HourlyAnswer> => {
    const before = current;
    const context = { day, ...before.plan };
    const failure = (task.follows || task === tasks[0]) && !same(before.plan, expected) ? 'context' : undefined;
    if (!('reason' in task)) expected = task.focus;
    return {
      failure,
      request: () => hourlyRequest({ question: task.question, context }),
      mock: mock(task),
      read: (body) => hourlyReply(body, context),
      checkPlan(plan) {
        if ('reason' in task || plan.intent !== task.plan.intent) return 'intent';
        if (!same(plan, task.plan)) return 'target';
      },
      apply(plan) {
        current = answerHourly(boxes, plan, before);
        return current;
      },
      check: (answer) => ('plan' in task ? checkHost(task, day, boxes, answer, before) : undefined),
    };
  };
}

export function evaluateHourly(args: string[]) {
  return evaluateChainSuite(args, { suite: 'hourly', version: 1, path: HOURLY_PATH, source: import.meta.url, dataVersion: HOURLY_VERSION, chains, start: startChain });
}

if (import.meta.main) await runSuite(evaluateHourly);
