// 一次回答在本机按两种宽度、三种详略复用。题目、行号和方向预先核定，不从待测结果推算。
import { isDeepStrictEqual as same } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { renderAgentChartSVG } from '../../playground/agent/src/chart.ts';
import { densityScene } from '../../playground/agent/src/density.ts';
import { resolvePresentation } from '../../playground/agent/src/presentation.ts';
import { PRESENTATION_PATH, presentationReply } from '../../playground/agent/src/presentation-transport.ts';
import { createSuiteClient, runSuite, suiteHash, suiteMetrics, suiteOptions } from './suite.ts';

import type { ChartFocus } from '../../playground/agent/src/chart.ts';
import type { LabelRole } from '../../playground/agent/src/density.ts';
import type { Presentation } from '../../playground/agent/src/presentation.ts';
import type { PresentationPlan } from '../../playground/agent/src/presentation-transport.ts';
import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

const days = ['1日', '2日', '3日', '4日', '5日', '6日', '7日', '8日'];
const columns = {
  south: { name: '南馆客流', values: [110, 140, 190, 70, 110, 135, 160, 160] },
  north: { name: '北馆客流', values: [104, 142, 142, 135, 135, 150, 155, 160] },
};
const dataset = createSeriesDataset(
  {
    datasetId: 'visitors',
    version: 'v1',
    fields: [{ id: 'day', name: '日期', type: 'time' }, ...Object.entries(columns).map(([id, { name }]) => ({ id, name, unit: '人', type: 'number' as const }))],
  },
  days.map((day, i) => ({ day, south: columns.south.values[i], north: columns.north.values[i] })),
);
const { schema } = dataset;

interface Task {
  id: string;
  question: string;
  reading: PresentationPlan['reading'];
  series: (keyof typeof columns)[];
  format?: PresentationPlan['format'];
  focus?: ChartFocus;
  labels: LabelRole[];
  expanded?: LabelRole[];
  steps?: string[];
  zoom?: { start: number; focus: ChartFocus };
}
const both: LabelRole[] = ['point', 'reference'];
const ends = { series: 0, index: 7, reference: { series: 0, index: 0 } };
const swing = { series: 0, index: 3, reference: { series: 0, index: 2 } };
const turn = { series: 0, index: 2, reference: { series: 0, index: 1 }, span: { from: 1, to: 3 } };

const tasks: Task[] = [
  { id: 'number', question: '最后一天南馆客流多少人？只报数字。', series: ['south'], format: 'number', reading: 'latest', labels: [] },
  { id: 'plain', question: '用折线画每天的南馆客流，不加任何重点标注。', series: ['south'], reading: 'plain', labels: [] },
  { id: 'point', question: '用折线画每天的南馆客流，标出最高点。', series: ['south'], reading: 'max', focus: { series: 0, index: 2 }, labels: ['point'] },
  { id: 'change', question: '在南馆每日客流折线上对比首尾变化。', series: ['south'], reading: 'change', focus: ends, labels: both, steps: ['up', 'up', 'down', 'up', 'up', 'up', 'equal'] },
  { id: 'turn', question: '在南馆每日客流折线上标出最明显的转折。', series: ['south'], reading: 'turn', focus: turn, labels: ['point'], expanded: [...both, 'context'], zoom: { start: 0, focus: turn } },
  { id: 'streak', question: '在南馆每日客流折线上标出连续同向变化最长的一段。', series: ['south'], reading: 'streak', focus: { series: 0, index: 6, reference: { series: 0, index: 3 }, span: { from: 3, to: 6 } }, labels: both },
  { id: 'swing', question: '在南馆每日客流折线上标出相邻两天变化幅度最大的一次。', series: ['south'], reading: 'swing', focus: swing, labels: both, zoom: { start: 1, focus: { series: 0, index: 2, reference: { series: 0, index: 1 } } } },
  { id: 'range', question: '在南馆每日客流折线上对比最高和最低两天。', series: ['south'], reading: 'range', focus: { series: 0, index: 2, reference: { series: 0, index: 3 } }, labels: both },
  { id: 'gap', question: '用两条折线对比南馆客流与北馆客流，标出差距最大的一天。', series: ['south', 'north'], reading: 'gap', focus: { series: 0, index: 3, reference: { series: 1, index: 3 } }, labels: both },
  { id: 'higher', question: '用两条折线画南馆和北馆每日客流，标出南馆严格高于北馆的每一天。', series: ['south', 'north'], reading: 'higher', focus: { series: 0, comparison: 'higher' }, labels: [] },
  { id: 'pair', question: '在南馆每日客流折线上标出相邻变化幅度最大的一次，另配一张逐日增减图。', series: ['south'], format: 'pair', reading: 'swing', focus: swing, labels: [], expanded: both },
  { id: 'fallback', question: '在北馆每日客流折线上标出最明显的转折。', series: ['north'], reading: 'turn', focus: ends, labels: both, steps: ['up', 'equal', 'down', 'equal', 'up', 'up', 'up'] },
];

function expectedPlan({ series, reading, format = 'chart' }: Task): PresentationPlan {
  return { datasetId: schema.datasetId, version: schema.version, label: 'day', series, reading, format, mark: format === 'number' ? 'none' : 'line' };
}

function checkAnswer(task: Task, result: Presentation) {
  if (result.format !== (task.format ?? 'chart')) return 'format';
  if (result.format === 'number') return 'chart' in result || 'focus' in result || 'brief' in result || !same(result.amount, { value: 160, unit: '人', signed: false, indices: [7] }) ? 'readout' : null;
  const { chart, focus } = result;
  const original = task.series.map((key) => columns[key]);
  if (chart.mark !== 'line' || chart.unit !== '人' || !same(chart.labels, days) || !same(chart.series, original)) return 'primary';
  if (!same(focus, task.focus)) return 'focus';
  if (result.format === 'chart') {
    if (task.id === 'fallback' && result.reading !== 'change') return 'fallback';
    return 'brief' in result ? 'companion' : null;
  }
  const { companion, offset, highlights } = result.brief;
  if (offset !== 1 || companion.mark !== 'bar' || companion.series.length !== 1 || !same(companion.labels, days.slice(1)) || !same(companion.series[0].values, [30, 50, -120, 40, 25, 25, 0]) || !same(highlights, [2])) return 'companion';
  return null;
}

const modes = ['compact', 'adaptive', 'expanded'] as const;
const widths = [760, 320];
function counters() {
  return widths.flatMap((width) => modes.map((mode) => ({ width, mode, checked: 0, labels: 0, steps: 0, lenses: 0, tooFew: 0, tooMany: 0 })));
}

function checkScene(task: Task, result: Presentation, row: ReturnType<typeof counters>[number]) {
  const { width, mode } = row;
  const { decision, drawing, focus, zoom } = densityScene(result, mode, width);
  const all = task.expanded ?? task.labels;
  const required = mode === 'compact' ? [] : mode === 'expanded' ? all : task.labels;
  const steps = mode !== 'compact' && !!task.steps;
  const local = !!task.zoom && width === 320;
  const lens = mode === 'expanded' ? !!task.zoom : mode === 'adaptive' && local;
  const expectedFocus = steps ? { ...task.focus, comparison: 'change' } : task.focus;
  let centers: number[] = [];
  const svg = result.format === 'number' ? '' : renderAgentChartSVG(result.chart, [], false, { width, height: 260 }, focus, (layout) => (centers = layout.centers), drawing);
  const attributes = (pattern: RegExp) => Array.from(svg.matchAll(pattern), (match) => match[1]);
  const labels = attributes(/data-annotation-label="([^"]+)"/g);
  const directions = Array.from(svg.matchAll(/data-chart-step="(\d+)" data-direction="(\w+)"/g), ([, i, direction]) => i + ':' + direction).sort();

  // 三组都以事先列出的按需内容为参照。统计多给或少给的场景数，独立检查每种模式自身的约定。
  row.checked++;
  row.labels += labels.length;
  row.steps += directions.length;
  row.lenses += Number(!!zoom);
  const needed = task.steps?.length ?? 0;
  row.tooFew += Number(task.labels.some((role) => !labels.includes(role)) || (local && !zoom) || directions.length < needed);
  row.tooMany += Number(labels.some((role) => !task.labels.some((r) => r === role)) || labels.length > task.labels.length || (!local && !!zoom) || directions.length > needed);

  if (!same(focus, expectedFocus)) return 'scene-focus';
  if (decision.lens !== lens || !!zoom !== lens) return 'lens';
  if (zoom && task.zoom) {
    const { start, focus } = task.zoom;
    if (!same(zoom.focus, focus) || !same(zoom.chart.labels, days.slice(start, start + 5)) || !same(zoom.chart.series[0].values, columns.south.values.slice(start, start + 5))) return 'window';
  }
  const { index, reference, span } = task.focus ?? {};
  const positions = { point: index, reference: reference?.index, context: span?.to };
  const anchors = Array.from(svg.matchAll(/data-annotation-anchor="([^"]+)" cx="([^"]+)"/g), ([, role, x]) => [role, centers.indexOf(Number(x))]);
  const expectedAnchors = all.map((role) => [role, positions[role]]);
  if (!same(anchors, expectedAnchors) || !same(attributes(/data-annotation-range="([^"]+)"/g), span ? [span.from + ':' + span.to] : [])) return 'anchors';
  if (!same(attributes(/data-chart-higher="(\d+)"/g), task.id === 'higher' ? ['0', '2', '6'] : [])) return 'higher';
  if (decision.steps !== steps || !same(directions, steps ? task.steps!.map((direction, i) => i + 1 + ':' + direction) : [])) return 'steps';
  if (!same(labels, required) || !same(decision.labels, required)) return 'labels';
  return null;
}

export async function evaluateDensity(args: string[]) {
  const { endpoint, live, repeat, plan: planOnly } = suiteOptions(args, PRESENTATION_PATH);
  const hash = suiteHash(import.meta.url);
  const cases = tasks.map(({ id }) => id);
  const attempted = cases.length * repeat;
  const plan = { suite: 'density', version: 1, hash, live, repeat, cases, widths, modes, maxRequests: live ? attempted : 0 };
  if (planOnly) return plan;

  const byMode = counters();
  const misses: { round: number; id: string; failure: string }[] = [];
  const usage: ModelUsage[] = [];
  const times: number[] = [];
  const client = createSuiteClient(endpoint, { onElapsed: (ms) => times.push(ms) });

  async function request(question: string) {
    const { body, usage: measured } = await client.request(bindingRequest({ schema, question }));
    if (measured) usage.push(measured);
    return body;
  }

  function grade(task: Task, body: unknown) {
    let reply;
    try {
      reply = presentationReply(body, schema);
    } catch {
      return 'invalid-plan';
    }
    if ('question' in reply) return 'clarification';
    const expected = expectedPlan(task);
    for (const key of ['format', 'series', 'reading', 'mark', 'label'] as const) if (!same(reply.plan[key], expected[key])) return key;
    const result = resolvePresentation(dataset, reply.plan);
    let failure = checkAnswer(task, result);
    if (failure) return failure;
    for (const row of byMode) {
      const error = checkScene(task, result, row);
      if (error) failure ??= [row.mode, row.width, error].join('-');
    }
    return failure;
  }
  for (let round = 1; round <= repeat; round++) {
    for (const task of tasks) {
      const failure = grade(task, live ? await request(task.question) : { plan: expectedPlan(task) });
      if (failure) misses.push({ round, id: task.id, failure });
    }
  }
  return { ...plan, model: client.model, attempted, passed: attempted - misses.length, byMode, misses, ...suiteMetrics(attempted, times, usage) };
}

if (import.meta.main) await runSuite(evaluateDensity);
