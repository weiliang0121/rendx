import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';

import { initialComposition, resolveComposition } from '../../playground/agent/src/composition.ts';
import { COMPOSITION_SAMPLES, parseCompositionTable } from '../../playground/agent/src/composition-samples.ts';
import { COMPOSITION_PATH, compositionReply, compositionRequest } from '../../playground/agent/src/composition-transport.ts';
import { localAgentURL } from './evaluate.ts';

import type { CompositionTable } from '../../playground/agent/src/composition-stats.ts';
import type { CompositionPlan, CompositionContext } from '../../playground/agent/src/composition-transport.ts';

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

export async function evaluateComposition(args: string[]) {
  const { values } = parseArgs({ args, options: { live: { type: 'boolean', default: false }, plan: { type: 'boolean' }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const endpoint = new URL(COMPOSITION_PATH, localAgentURL(values.url));
  const repeat = Number(values.repeat);
  const cases = chains.flatMap((c) => c.tasks.map((t) => t.id));
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./composition.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .update(JSON.stringify([power, weekly, bookstore]))
    .digest('hex');
  const plan = { suite: 'composition', version: 1, hash, live: values.live, repeat, cases, chains: chains.length, maxRequests: values.live ? cases.length * repeat : 0 };
  if (values.plan) return plan;
  let model: string | null = null;
  let attempted = 0,
    usageReports = 0;
  const totals = { input: 0, output: 0, total: 0 };
  const times: number[] = [];
  const misses: { round: number; id: string; failure: string }[] = [];
  const batches: { round: number; attempted: number; passed: number }[] = [];
  let interrupted = false;
  for (let round = 1; round <= repeat && !interrupted; round++) {
    const offset = misses.length,
      start = attempted;
    scenario: for (const chain of chains) {
      const { table } = chain;
      const schema = { fields: table.fields, count: table.periods.length };
      let actual = resolveComposition(table, initialComposition(table)).context;
      let expected = chain.start;
      for (const task of chain.tasks) {
        const request = compositionRequest({ schema, context: actual, question: task.question });
        let failure = same(actual, expected) ? undefined : 'context';
        let body: unknown = 'reason' in task ? { question: task.reason } : { plan: task.plan };
        attempted++;
        if (values.live) {
          const time = performance.now();
          try {
            const response = await fetch(endpoint, { method: 'POST', headers: { origin: endpoint.origin, 'content-type': 'application/json' }, body: JSON.stringify(request), redirect: 'error', signal: AbortSignal.timeout(75000) });
            if (!response.ok && response.status !== 422) throw new Error('service');
            const result = await response.json();
            times.push(Math.round(performance.now() - time));
            if (typeof result?.model !== 'string' || !/^deepseek-[a-z0-9.-]+$/i.test(result.model) || (model && model !== result.model)) throw new Error('model');
            model = result.model;
            const { input, output, total } = result.usage ?? {};
            if ([input, output, total].every((n) => Number.isSafeInteger(n) && n >= 0) && input + output === total) {
              usageReports++;
              totals.input += input;
              totals.output += output;
              totals.total += total;
            }
            body = response.ok ? result : null;
          } catch {
            misses.push({ round, id: task.id, failure: 'service' });
            interrupted = true;
            break scenario;
          }
        }
        if ('plan' in task) expected = { from: task.plan.from, to: task.plan.to, reading: task.plan.reading, focus: task.focus };
        try {
          const reply = compositionReply(body, schema);
          if ('question' in reply) {
            if (!('reason' in task)) failure ??= 'clarification';
            else if (!reply.question.includes(task.reason)) failure ??= 'reason';
          } else {
            const { plan } = reply;
            if ('reason' in task || task.plan.reading !== plan.reading) failure ??= 'reading';
            else if (task.plan.from !== plan.from || task.plan.to !== plan.to) failure ??= 'periods';
            else if (task.plan.part !== plan.part) failure ??= 'part';
            try {
              const result = resolveComposition(table, plan, actual.focus);
              actual = result.context;
              if ('plan' in task) failure ??= check(task, table, result);
            } catch {
              failure ??= 'host';
            }
          }
        } catch {
          failure ??= 'invalid-plan';
        }
        if (failure) misses.push({ round, id: task.id, failure });
      }
    }
    batches.push({ round, attempted: attempted - start, passed: attempted - start - (misses.length - offset) });
  }
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ...plan, model, attempted, passed: attempted - misses.length, misses, batches, interrupted, usageReports, tokens: usageReports === attempted ? totals : null, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

if (import.meta.main) {
  try {
    const report = await evaluateComposition(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = report.interrupted ? 2 : 1;
  } catch {
    console.error('请核对本机服务与评测参数，使用 --plan 预览调用上限。');
    process.exitCode = 2;
  }
}
