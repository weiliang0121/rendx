// 独立于 hourly v1。固定题目、期望区间和读数，不调用受测的模式识别函数构造期望。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';

import { answerHourly } from '../../playground/agent/src/hourly-answer.ts';
import { HOURLY_VERSION, hourlyBoxes, TEMPERATURE_DAYS, TEMPERATURE_READINGS } from '../../playground/agent/src/hourly-data.ts';
import { HOURLY_MARKS, HOURLY_PATH, hourlyReply, hourlyRequest } from '../../playground/agent/src/hourly-transport.ts';
import { patternFigure } from '../../playground/agent/src/pattern-figure.ts';
import { localAgentURL } from './evaluate.ts';

import type { HourlyAnswer } from '../../playground/agent/src/hourly-answer.ts';
import type { HourlyContext, HourlyPlan } from '../../playground/agent/src/hourly-transport.ts';
import type { PatternMark, PatternPlot } from '../../playground/agent/src/pattern-figure.ts';
import type { PatternKind } from '../../playground/agent/src/patterns.ts';

interface Expected {
  intent: PatternKind;
  hour: number;
  text: string[];
  // 6 月几日、起止格、带方向的界限（负号表示查下界）。
  windows: [number, number, number, number][];
}

const isolated: Expected = {
  intent: 'isolated',
  hour: 18,
  text: ['18 时', '2 次孤立离群', '共 3 次离群', '06-11 18:55'],
  windows: [
    [4, 9, 9, 4.59],
    [8, 3, 3, 4.59],
  ],
};
const repeat18: Expected = { intent: 'recurring', hour: 18, text: ['18:10 – 18:20', '14 天中有 3 天重复偏高', '连续 3 次', '4.29 ℃'], windows: [1, 8, 13].map((day) => [day, 2, 4, 4.29]) };
const repeat13: Expected = { intent: 'recurring', hour: 13, text: ['13:40 – 13:50', '14 天中有 5 天重复偏高', '连续 3 次', '4.54 ℃'], windows: [1, 3, 8, 11, 13].map((day) => [day, 8, 10, 4.54]) };
const sustained18: Expected = {
  intent: 'sustained',
  hour: 18,
  text: ['连续 5 次低于', '4.09 ℃', '06-05', '18:15 – 18:35', '20 分钟', '9 段'],
  windows: [
    [5, 3, 7, -4.09],
    [14, 1, 5, -4.09],
    [1, 8, 11, -4.09],
    [2, 6, 9, 4.29],
    [7, 7, 10, 4.29],
    [8, 1, 4, 4.29],
    [9, 0, 3, -4.09],
    [12, 8, 11, 4.29],
    [13, 2, 5, 4.29],
  ],
};
const sustained13: Expected = {
  intent: 'sustained',
  hour: 13,
  text: ['连续 7 次高于', '4.54 ℃', '06-07', '13:10 – 13:40', '30 分钟', '9 段'],
  windows: [
    [7, 2, 8, 4.54],
    [3, 5, 10, 4.54],
    [9, 4, 9, -4.3],
    [5, 0, 4, -4.3],
    [6, 2, 6, -4.3],
    [8, 7, 11, 4.54],
    [13, 1, 5, -4.3],
    [1, 8, 11, 4.54],
    [11, 8, 11, 4.54],
  ],
};

interface Task {
  id: string;
  question: string;
  plan: HourlyPlan;
  result: Expected;
  mark?: PatternMark;
}

interface Clarification {
  id: string;
  question: string;
  reason: RegExp;
  mock: { plan: HourlyPlan } | { question: string };
}

const chains: { day: string; tasks: (Task | Clarification)[] }[] = [
  {
    day: 'all',
    tasks: [
      { id: 'auto', question: '帮我从全天的测温记录中自动挑出最值得注意的变化，标在图上。', plan: { intent: 'patterns' }, result: isolated },
      { id: 'bar', question: '把刚才的明细换成柱状图。', plan: { intent: 'isolated', hour: 18, mark: 'bar' }, result: isolated },
      { id: 'basis', question: '把刚才结论的原始测温记录给我看看。', plan: { intent: 'evidence' }, result: isolated, mark: 'bar' },
      { id: 'area', question: '这张明细图再换成面积图。', plan: { intent: 'isolated', hour: 18, mark: 'area' }, result: isolated },
    ],
  },
  {
    day: 'all',
    tasks: [
      { id: 'spikes', question: '18 点有哪些只出现一次、前后又正常的孤立离群点？', plan: { intent: 'isolated', hour: 18 }, result: isolated },
      { id: 'repeat-18', question: '这个小时有没有多天反复偏高或偏低的相同时段？用面积图标出来。', plan: { intent: 'recurring', hour: 18, mark: 'area' }, result: repeat18 },
      { id: 'run-18', question: '在当前小时里，用折线图找出持续偏高或偏低的一段。', plan: { intent: 'sustained', hour: 18, mark: 'line' }, result: sustained18 },
      { id: 'cause', question: '刚才这段持续偏离是因为制冷设备坏了吗？', reason: /无法判断原因/, mock: { question: '单看温度记录无法判断原因。' } },
    ],
  },
  {
    day: 'all',
    tasks: [
      { id: 'repeat-13', question: '13 点有哪些跨日重复偏离的时段？用柱状图标出来。', plan: { intent: 'recurring', hour: 13, mark: 'bar' }, result: repeat13 },
      { id: 'line', question: '改回折线图。', plan: { intent: 'recurring', hour: 13, mark: 'line' }, result: repeat13 },
      { id: 'run-13', question: '这里有没有连续多次测温都在箱体同一侧之外的情况？画成柱状图。', plan: { intent: 'sustained', hour: 13, mark: 'bar' }, result: sustained13 },
    ],
  },
  { day: 'all', tasks: [{ id: 'none-09', question: '只看上午 9 点，是否有不同日期在相同时间反复偏高或偏低？', plan: { intent: 'recurring', hour: 9 }, result: { intent: 'recurring', hour: 9, text: ['09 时', '没有符合条件', '至少 3 天'], windows: [] } }] },
  {
    day: '2026-06-02',
    tasks: [
      { id: 'single', question: '这一天哪个小时有孤立的尖峰或低谷？', plan: { intent: 'isolated' }, result: { intent: 'isolated', hour: 4, text: ['04 时', '1 次孤立离群'], windows: [[2, 3, 3, -3.3975]] } },
      { id: 'need-days', question: '这个时段有没有跨日重复出现的偏离？', reason: /至少需要 3 天.*全部日期/, mock: { plan: { intent: 'recurring', hour: 4 } } },
    ],
  },
];

function checkFigure(plot: PatternPlot, mark: PatternMark) {
  const { start, end, boundary, values, labels } = plot;
  const svg = patternFigure(plot, mark, 880, false);
  const paths = svg.match(/<path /g)?.length ?? 0;
  if (mark === 'bar' ? svg.match(/<rect [^>]*stroke="none"/g)?.length !== values.length : paths !== (mark === 'line' ? 1 : 2)) return 'figure-mark';
  if (!svg.includes(`data-pattern-start="${start}" data-pattern-end="${end}"`)) return 'figure-window';
  const axis = Array.from(svg.matchAll(/<text x="[^"]+" y="([\d.]+)"[^>]*>([\d.]+)<\/text>/g), (m) => [Number(m[2]), Number(m[1])]);
  if (axis.length < 2) return 'figure-axis';
  // 从实际刻度还原数值位置，避免照抄明细图所用的纵轴范围和留白。
  const [[a, ya], [b, yb]] = axis;
  const y = (v: number) => ya + ((v - a) * (yb - ya)) / (b - a);
  const limit = svg.match(/data-boundary="([\d.]+)" x1="([\d.]+)" x2="([\d.]+)" y1="([\d.]+)" y2="([\d.]+)"/);
  if (!limit || Number(limit[1]) !== boundary || Math.abs(Number(limit[4]) - y(boundary)) > 0.001 || limit[4] !== limit[5]) return 'figure-boundary';
  const x = (i: number) => Number(limit[2]) + ((i + 0.5) * (Number(limit[3]) - Number(limit[2]))) / labels.length;
  const points = Array.from(svg.matchAll(/data-slot="(\d+)" cx="([\d.]+)" cy="([\d.]+)"/g));
  if (points.length !== end - start + 1 || points.some(([, slot, cx, cy], j) => Number(slot) !== start + j || Math.abs(Number(cx) - x(start + j)) > 0.001 || Math.abs(Number(cy) - y(values[start + j])) > 0.001)) return 'figure-position';
  const readings = Array.from(svg.matchAll(/data-reading="([\d.]+)"[^>]*>([^<]+)<\/text>/g), ([, value, text]) => [Number(value), Number(text)]);
  const ticks = Array.from(svg.matchAll(/>(\d\d:\d\d)<\/text>/g), (m) => m[1]);
  const expected = values.slice(start, end + 1).map((v) => [v, v]);
  if (!same(readings, expected) || !same(ticks, labels)) return 'figure-reading';
}

function checkAnswer(task: Task, day: string, current: HourlyAnswer, before: HourlyAnswer) {
  const { intent, hour, text, windows } = task.result;
  if (current.evidence !== (task.plan.intent === 'evidence') || (current.evidence && !same(current, { ...before, evidence: true }))) return 'evidence';
  if (!text.every((t) => (current.headline + ' ' + current.detail).includes(t))) return 'readout';
  const pattern = current.pattern;
  if (!windows.length) return pattern ? 'unexpected-pattern' : undefined;
  if (!pattern || pattern.kind !== intent || !same(pattern.dates, day === 'all' ? TEMPERATURE_DAYS : [day]) || windows.length !== pattern.traces.length) return 'pattern';
  for (const [i, [date, start, end, limit]] of windows.entries()) {
    const cycle = '2026-06-' + String(date).padStart(2, '0');
    const { span, plot, title, note } = pattern.traces[i];
    if (!same(span, { cycle, start, end, side: limit < 0 ? 'low' : 'high' }) || plot.start !== start || plot.end !== end) return 'window';
    const rows = TEMPERATURE_READINGS.filter((row) => row.date === cycle && Number(row.time.slice(0, 2)) === hour);
    if (plot.unit !== '℃' || rows.length !== plot.values.length || rows.length !== plot.labels.length || rows.some((r, j) => r.value !== plot.values[j] || r.time !== plot.labels[j])) return 'records';
    const label = (limit < 0 ? '下' : '上') + (intent === 'isolated' ? '界' : '四分位数');
    if (plot.boundary !== Math.abs(limit) || plot.boundaryLabel !== label) return 'boundary';
    const extreme = (limit < 0 ? Math.min : Math.max)(...plot.values.slice(start, end + 1));
    if (![cycle, rows[start].time, rows[end].time].every((t) => title.includes(t)) || !note.includes(extreme.toFixed(2) + ' ℃') || !note.includes(label)) return 'readout';
    for (const mark of HOURLY_MARKS) {
      const failure = checkFigure(plot, mark);
      if (failure) return mark + '-' + failure;
    }
  }
}

export async function evaluatePatterns(args: string[]) {
  const { values } = parseArgs({ args, options: { live: { type: 'boolean', default: false }, plan: { type: 'boolean' }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const endpoint = new URL(HOURLY_PATH, localAgentURL(values.url));
  const repeat = Number(values.repeat);
  const cases = chains.flatMap((c) => c.tasks.map((t) => t.id));
  const attempted = repeat * cases.length;
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./patterns.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  const plan = { suite: 'patterns', version: 1, dataVersion: HOURLY_VERSION, hash, live: values.live, repeat, cases, chains: chains.length, maxRequests: values.live ? attempted : 0 };
  if (values.plan) return plan;

  const times: number[] = [];
  const totals = { input: 0, output: 0, total: 0 };
  let usageReports = 0;
  let model: string | null = null;
  async function request(question: string, context: HourlyContext) {
    const start = performance.now();
    const response = await fetch(endpoint, { method: 'POST', headers: { origin: endpoint.origin, 'content-type': 'application/json' }, body: JSON.stringify(hourlyRequest({ question, context })), redirect: 'error', signal: AbortSignal.timeout(75000) });
    if (!response.ok && response.status !== 422) throw new Error('本机服务不可用。');
    const body = await response.json();
    times.push(Math.round(performance.now() - start));
    if (typeof body?.model !== 'string' || !/^[a-z0-9.-]+$/i.test(body.model) || (model && model !== body.model)) throw new Error('模型缺失或中途变更。');
    model = body.model;
    const { input, output, total } = body.usage ?? {};
    if ([input, output, total].every((n) => Number.isSafeInteger(n) && n >= 0) && input + output === total) {
      usageReports++;
      totals.input += input;
      totals.output += output;
      totals.total += total;
    }
    return response.ok ? body : null;
  }

  const misses: { round: number; id: string; failure: string }[] = [];
  for (let round = 1; round <= repeat; round++)
    for (const { day, tasks } of chains) {
      const boxes = hourlyBoxes(TEMPERATURE_READINGS.filter((row) => day === 'all' || row.date === day));
      let current = answerHourly(boxes, { intent: 'overview' });
      let expected: HourlyPlan = { intent: 'overview', hour: day === 'all' ? 14 : 15, other: day === 'all' ? 9 : 10 };
      for (const task of tasks) {
        const before = current;
        const context = { day, ...before.plan };
        const body = values.live ? await request(task.question, context) : 'reason' in task ? task.mock : { plan: task.plan };
        let failure = !same(before.plan, expected) ? 'context' : undefined;
        if ('result' in task) {
          const { intent, hour, windows } = task.result;
          expected = { intent, hour, ...(windows.length && { mark: task.mark ?? task.plan.mark ?? 'line' }) };
        }
        try {
          const reply = hourlyReply(body, context, task.question);
          if ('question' in reply) {
            if (!('reason' in task)) failure ??= 'clarification';
            else if (!task.reason.test(reply.question)) failure ??= 'reason';
          } else {
            if ('reason' in task || task.plan.intent !== reply.plan.intent) failure ??= 'intent';
            else if (task.plan.hour !== reply.plan.hour) failure ??= 'target';
            else if (task.plan.mark !== reply.plan.mark) failure ??= 'mark';
            // 判错也按实际返回的计划更新页面，保留后续追问真正看到的上下文。
            try {
              current = answerHourly(boxes, reply.plan, before);
              if (!same(current.plan, expected)) failure ??= 'focus';
              if ('result' in task) failure ??= checkAnswer(task, day, current, before);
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
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ...plan, model, attempted, passed: attempted - misses.length, misses, usageReports, tokens: usageReports === attempted ? totals : null, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

if (import.meta.main) {
  try {
    const report = await evaluatePatterns(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请核对本机服务和参数，使用 --plan 预览调用上限。');
    process.exitCode = 2;
  }
}
