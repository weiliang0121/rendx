import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';

import { analysisEvidence, parseAnalysisTable, resolveAnalysis } from '../../playground/agent/src/analysis.ts';
import { ANALYSIS_PATH, analysisReply, analysisRequest } from '../../playground/agent/src/analysis-transport.ts';
import { localAgentURL } from './evaluate.ts';

import type { AnalysisAnswer, AnalysisTable } from '../../playground/agent/src/analysis.ts';
import type { AnalysisContext, AnalysisPlan } from '../../playground/agent/src/analysis-transport.ts';

type Expected = { plan: AnalysisPlan; rows: number[] } & ({ kind: 'trend'; delta: number } | { kind: 'relation'; r: number; fit?: number } | { kind: 'distribution'; median: number } | { kind: 'composition'; focus: number; points: number });
type Task = { id: string; question: string; select?: { start: number; end: number; focus: number } } & (Expected | { reason: string });

// 行号从原表首条记录的 0 开始。预期选区、突出行、数值和排名均在运行宿主前指定。
// select 是发问前的手动操作，focus 是在新选区上重算上一张图后应突出的列。
const chains: { table: AnalysisTable; tasks: Task[] }[] = [
  {
    table: parseAnalysisTable('日期,地铁,公交,轮渡\n周一,70,20,10\n周二,20,60,20\n周三,21,59,20\n周四,23,57,20\n周五,24,56,20\n周六,50,30,20\n周日,10,70,20', true),
    tasks: [
      { id: 'swing', select: { start: 1, end: 5, focus: 0 }, question: '地铁在哪两个相邻时点之间变化幅度最大？', plan: { reading: 'swing', field: 0 }, kind: 'trend', rows: [4, 5], delta: 26 },
      { id: 'pair', question: '用它做横轴，公交做纵轴，看看整体相关性。', plan: { reading: 'overall', field: 0, other: 1 }, kind: 'relation', rows: [], r: -1 },
      { id: 'box', question: '只看地铁的分布，有没有离群点？', plan: { reading: 'box', field: 0 }, kind: 'distribution', rows: [5], median: 23 },
      { id: 'part', question: '它的份额从头到尾变了几个百分点？', plan: { reading: 'part', field: 0 }, kind: 'composition', rows: [1, 5], focus: 0, points: 30 },
      { id: 'date', question: '改看 7 月 2 日到 7 月 4 日，地铁的占比怎么变？', reason: '日期' },
    ],
  },
  {
    table: parseAnalysisTable('试次,温度,电阻\n甲,12,22\n乙,13,21\n丙,14,44\n丁,15,19\n戊,16,18', false),
    tasks: [
      { id: 'deviation', question: '横轴用温度，纵轴用电阻，哪条记录离拟合线的纵向距离最大？', plan: { reading: 'deviation', field: 0, other: 1 }, kind: 'relation', rows: [2], r: -10 / Math.sqrt(4708), fit: 24.8 },
      { id: 'swap', question: '交换横纵轴，只看整体线性相关方向。', plan: { reading: 'overall', field: 1, other: 0 }, kind: 'relation', rows: [], r: -10 / Math.sqrt(4708) },
      { id: 'median', question: '单看现在横轴的分布，中位数是多少？', plan: { reading: 'box', field: 1 }, kind: 'distribution', rows: [2], median: 21 },
      { id: 'units', question: '电阻占温度和电阻合计的百分比变了多少？', reason: '同单位' },
      { id: 'cause', question: '能确定是温度变化导致了电阻变化吗？', reason: '因果' },
    ],
  },
  {
    table: parseAnalysisTable('批次,鲜食,酿造,烘干\n果一,10,15,75\n果二,30,15,55\n果三,20,20,60\n果四,30,25,45\n果五,25,30,45\n果六,40,120,40', true),
    tasks: [
      { id: 'gain', question: '从首批到末批，哪种用途的占比上升最多？', plan: { reading: 'gain' }, kind: 'composition', rows: [0, 5], focus: 1, points: 45 },
      { id: 'streak', question: '改看它的原值，连续同向变化最长的是哪一段？', plan: { reading: 'streak', field: 1 }, kind: 'trend', rows: [1, 2, 3, 4, 5], delta: 105 },
      { id: 'subset', select: { start: 1, end: 4, focus: 1 }, question: '还是它，用箱线图看看分布。', plan: { reading: 'box', field: 1 }, kind: 'distribution', rows: [], median: 22.5 },
      { id: 'loss', question: '这个范围里哪种用途的占比下降最多？', plan: { reading: 'loss' }, kind: 'composition', rows: [1, 4], focus: 2, points: -10 },
      { id: 'range', question: '它的最高原值和最低原值差多少？', plan: { reading: 'range', field: 2 }, kind: 'trend', rows: [3, 2], delta: 15 },
    ],
  },
  {
    table: parseAnalysisTable('批次,竹材,纸张,布料\n春一,70,10,20\n春二,10,30,60\n春三,7,32,61\n秋一,4,40,56\n秋二,10,50,40\n秋三,80,10,10', true),
    tasks: [
      { id: 'largest', question: '最后一批中份额最大的原料是哪种？', plan: { reading: 'largest' }, kind: 'composition', rows: [0, 5], focus: 0, points: 10 },
      { id: 'reselect', select: { start: 1, end: 4, focus: 1 }, question: '它的原值从头到尾增加了多少？', plan: { reading: 'change', field: 1 }, kind: 'trend', rows: [1, 4], delta: 20 },
      { id: 'filter', question: '只看它超过 35 的批次，比较首尾变化。', reason: '筛选' },
      { id: 'predict', question: '预测它下一批会是多少。', reason: '预测' },
      { id: 'resume', question: '它与布料的整体相关性如何？把布料放在横轴。', plan: { reading: 'overall', field: 2, other: 1 }, kind: 'relation', rows: [], r: -0.955819771511 },
    ],
  },
];

function expectedContext(task: Expected, { start, end }: AnalysisContext): AnalysisContext {
  const { reading, field, other } = task.plan;
  const focus = task.kind === 'composition' ? task.focus : field!;
  return { reading, focus, start, end, ...(other !== undefined && { other }) };
}

function check(task: Expected, table: AnalysisTable, expected: AnalysisContext, answer: AnalysisAnswer) {
  if (!same(answer.plan, task.plan) || !same(answer.context, expected)) return 'selection';
  if (!same(analysisEvidence(answer), task.rows)) return 'evidence';
  const { focus, other, start, end } = expected;
  const labels = table.labels.slice(start, end + 1);
  const rows = table.rows.slice(start, end + 1);
  const fields = table.schema.fields;
  const column = rows.map((row) => row[focus]);
  if (answer.kind === 'trend' && task.kind === 'trend') {
    const { view, insight } = answer.result;
    if (!same(view.chart.labels, labels) || !same(view.chart.series, [{ name: fields[focus], values: column }])) return 'records';
    if (insight.kind !== task.plan.reading || insight.delta !== task.delta || insight.base !== column[task.rows[0] - start] || insight.value !== column[task.rows.at(-1)! - start]) return 'values';
  }
  if (answer.kind === 'relation' && task.kind === 'relation') {
    const { plot, stats } = answer.result;
    const points = rows.map((row, i) => ({ id: i + 1, label: labels[i], x: row[focus], y: row[other!] }));
    if (plot.x !== fields[focus] || plot.y !== fields[other!] || !same(plot.points, points)) return 'records';
    if (stats.overall.n !== rows.length || !near(stats.overall.r, task.r)) return 'correlation';
    if (task.fit !== undefined && !near(plot.focus?.expected, task.fit)) return 'fit';
  }
  if (answer.kind === 'distribution' && task.kind === 'distribution') {
    const { field, labels: periods, values, median } = answer.result;
    if (field !== fields[focus] || !same(periods, labels) || !same(values, column)) return 'records';
    if (median !== task.median) return 'median';
  }
  if (answer.kind === 'composition' && task.kind === 'composition') {
    const { plot, winners, parts } = answer.result;
    const frames = plot.frames.map(({ label, values }) => ({ label, values }));
    const records = rows.map((values, i) => ({ label: labels[i], values }));
    if (plot.from !== 0 || plot.to !== rows.length - 1 || !same(plot.fields, fields) || !same(frames, records)) return 'records';
    if (plot.focus !== focus || !same(winners, [focus])) return 'ranking';
    const part = parts[focus];
    if (part.before !== column[0] || part.after !== column.at(-1) || !near(part.points, task.points)) return 'shares';
  }
}

function near(value: number | null | undefined, expected: number) {
  return value != null && Math.abs(value - expected) < 1e-8;
}

export async function evaluateAnalysis(args: string[]) {
  const { values } = parseArgs({ args, options: { live: { type: 'boolean', default: false }, plan: { type: 'boolean' }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const endpoint = new URL(ANALYSIS_PATH, localAgentURL(values.url));
  const repeat = Number(values.repeat);
  const cases = chains.flatMap((c) => c.tasks.map((t) => t.id));
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./analysis.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .update(JSON.stringify(chains))
    .digest('hex');
  const plan = { suite: 'analysis', version: 1, hash, live: values.live, repeat, cases, chains: chains.length, maxRequests: values.live ? cases.length * repeat : 0 };
  if (values.plan) return plan;
  let model: string | null = null;
  let attempted = 0,
    usageReports = 0;
  const totals = { input: 0, output: 0, total: 0 };
  const times: number[] = [];
  const misses: { round: number; id: string; failure: string }[] = [];
  const batches: { round: number; attempted: number; passed: number; passedChains: number }[] = [];
  let interrupted = false;
  for (let round = 1; round <= repeat && !interrupted; round++) {
    const offset = misses.length,
      start = attempted;
    let passedChains = 0;
    scenario: for (const chain of chains) {
      const before = misses.length;
      const { table } = chain;
      const { schema } = table;
      let expected: AnalysisContext = { reading: 'change', focus: 0, start: 0, end: schema.count - 1 };
      let actual = resolveAnalysis(table, { reading: 'change', field: 0 }, expected.start, expected.end);
      for (const task of chain.tasks) {
        let failure = same(actual.context, expected) ? undefined : 'context';
        if (task.select) {
          const { start, end } = task.select;
          expected = { ...expected, ...task.select };
          try {
            actual = resolveAnalysis(table, actual.plan, start, end);
          } catch {
            failure = 'host';
          }
        }
        if (!same(actual.context, expected)) failure ??= 'selection';
        const request = analysisRequest({ schema, context: actual.context, question: task.question });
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
        if ('plan' in task) expected = expectedContext(task, expected);
        try {
          const reply = analysisReply(body, schema);
          if ('question' in reply) {
            if (!('reason' in task)) failure ??= 'clarification';
            else if (!reply.question.includes(task.reason)) failure ??= 'reason';
          } else {
            const { plan } = reply;
            if ('reason' in task) failure ??= 'clarification';
            // 即使计划错了，也要保留宿主实际画出的图。下一轮不向模型泄露标准答案。
            try {
              actual = resolveAnalysis(table, plan, actual.context.start, actual.context.end);
              if ('plan' in task) {
                if (task.kind !== actual.kind) failure ??= 'chart';
                else if (task.plan.reading !== plan.reading) failure ??= 'reading';
                else if (task.plan.field !== plan.field || task.plan.other !== plan.other) failure ??= 'field';
                else failure ??= check(task, table, expected, actual);
              }
            } catch {
              failure ??= 'host';
            }
          }
        } catch {
          failure ??= 'invalid-plan';
        }
        if (failure) misses.push({ round, id: task.id, failure });
      }
      if (misses.length === before) passedChains++;
    }
    batches.push({ round, passedChains, attempted: attempted - start, passed: attempted - start - (misses.length - offset) });
  }
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ...plan, model, attempted, passed: attempted - misses.length, misses, batches, interrupted, usageReports, tokens: usageReports === attempted ? totals : null, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

if (import.meta.main) {
  try {
    const report = await evaluateAnalysis(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = report.interrupted ? 2 : 1;
  } catch {
    console.error('请核对本机服务与评测参数，使用 --plan 预览调用上限。');
    process.exitCode = 2;
  }
}
