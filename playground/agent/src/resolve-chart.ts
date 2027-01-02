import { readDiagramView } from './diagram-spec.ts';
import { ChartActionError, DEFAULT_PERCENT, MAX_HISTORY, MAX_PROMPT, dispatchData, isDatasetMode, isSkillVariant, orderChart, orders } from './protocol.ts';

import type { ChartData, ChatRequest, Detail, View } from './protocol.ts';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max;
const isMark = (mark: unknown): mark is ChartData['mark'] => mark === 'line' || mark === 'bar' || mark === 'area';
const isPercent = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
const isLabels = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 48 && value.every((label) => isText(label, 32)) && new Set(value).size === value.length;
const week = orders.map((row) => row.day);

export { ChartActionError };

// 明确的空值需要用户补充。自动修正参数可能把未知值变成 0 或删掉整个分类。
export class MissingValueError extends ChartActionError {}

export class CurrentDataConflictError extends ChartActionError {}

function checkMissingValues(series: unknown) {
  if (Array.isArray(series) && series.some((row) => isObject(row) && Array.isArray(row.values) && row.values.includes(null))) throw new MissingValueError('有分类的数值为空，原图已保留。请补充缺失数值，确认是零时再填 0。');
}

function readChart(value: unknown): ChartData {
  if (!isObject(value) || !isMark(value.mark) || !isText(value.title, 60) || typeof value.unit !== 'string' || value.unit.length > 12) throw new ChartActionError('图表字段无效。请提供图形、标题（最多 60 字）和单位（最多 12 字，无单位用空字符串）。');
  if (!isLabels(value.labels) || !value.labels.length) throw new ChartActionError('分类无效。请提供 1 到 48 个不重复的非空标签，每个最多 32 字。');
  const count = value.labels.length;
  if (!Array.isArray(value.series) || !value.series.length || value.series.length > 4) throw new ChartActionError('系列数量无效。请提供 1 到 4 条系列。');
  const series = value.series.map((row) => {
    if (!isObject(row) || !isText(row.name, 32)) throw new ChartActionError('系列名称无效。请提供非空名称，每个最多 32 字。');
    if (!Array.isArray(row.values) || row.values.length !== count || !row.values.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e15)) throw new ChartActionError('数据与分类不匹配。请为每个分类提供一个绝对值不超过 10¹⁵ 的数值。');
    return { name: row.name, values: row.values as number[] };
  });
  if (new Set(series.map((row) => row.name)).size !== series.length) throw new ChartActionError('系列名称重复。请为每条系列指定不同的名称。');
  return { title: value.title, unit: value.unit, labels: value.labels, mark: value.mark, series };
}

// current 可以重复传入相同的数据。选区裁剪后按原图的分类和系列顺序核对。
function checkCurrentData({ title, unit, labels, series }: Record<string, unknown>, chart: ChartData) {
  const matches = (input: unknown, expected: string[] | number[]) => Array.isArray(input) && input.length === expected.length && expected.every((value, i) => input[i] === value);
  const sameSeries =
    series === undefined ||
    (Array.isArray(series) &&
      series.length === chart.series.length &&
      chart.series.every(({ name, values }, i) => {
        const row = series[i];
        return isObject(row) && row.name === name && matches(row.values, values);
      }));
  if ((title !== undefined && title !== chart.title) || (unit !== undefined && unit !== chart.unit) || (labels !== undefined && !matches(labels, chart.labels)) || !sameSeries) {
    throw new CurrentDataConflictError('传入的数据与当前图表范围内的数据冲突，原图已保留。复用原数据时请省略自定义字段。修改数据请用 source=custom，提交完整的标题、单位、分类和系列。');
  }
}

function readDetail(value: unknown): Detail {
  if (isObject(value) && Object.keys(value).length === 2) {
    if (value.type === 'linked' && (value.focus === 'main' || value.focus === 'related')) return { type: 'linked', focus: value.focus };
    if (value.type === 'dispatch' && isPercent(value.percent)) return { type: 'dispatch', percent: value.percent };
  }
  throw new Error('订单图联动或分流参数无效');
}

// 只转交允许的角色和字段。订单数据始终从本地快照重算。
export function readRequest(body: unknown): ChatRequest {
  if (!isObject(body) || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > MAX_HISTORY) throw new Error('消息数量无效');
  const messages = body.messages.map((msg): ChatRequest['messages'][number] => {
    if (!isObject(msg) || (msg.role !== 'user' && msg.role !== 'assistant') || !isText(msg.content, msg.role === 'user' ? MAX_PROMPT : 6000)) throw new Error('消息无效');
    return { role: msg.role, content: msg.content };
  });
  if (messages[messages.length - 1].role !== 'user') throw new Error('缺少用户输入');
  const request: ChatRequest = { messages };
  const { skill, skillVariant, calculate, transform, references, repair, feedback, view, dataset } = body;
  if (dataset !== undefined) {
    if (!isDatasetMode(dataset) || view !== undefined || calculate || transform || references || repair) throw new Error('数据集查询须单独使用，不能同时指定图表或其他工具。');
    if (messages.length !== 1 || feedback !== undefined) throw new Error('数据集查询只接收本轮完整问题。');
    request.dataset = dataset;
  }
  if (calculate !== undefined && typeof calculate !== 'boolean') throw new Error('读图计算开关无效');
  if (references !== undefined && typeof references !== 'boolean') throw new Error('数据引用开关无效');
  if (references) {
    if ((!calculate && !transform) || !isObject(view) || view.source === 'diagram') throw new Error('数据引用需要在数值图上开启计算或变换');
    request.references = true;
  }
  if (transform !== undefined && typeof transform !== 'boolean') throw new Error('数据变换开关无效');
  if (transform) {
    if (calculate || repair || !isObject(view) || view.source === 'diagram') throw new Error('数据变换需要当前数值图，请关闭读图计算与自动纠错');
    request.transform = true;
  }
  if (skill !== undefined) {
    if (typeof skill !== 'boolean') throw new Error('Skill 开关无效');
    request.skill = skill;
  }
  if (skillVariant !== undefined) {
    if (!isSkillVariant(skillVariant) || skill === false) throw new Error('Skill 版本无效');
    request.skillVariant = skillVariant;
  }
  if (repair !== undefined) {
    if (typeof repair !== 'boolean') throw new Error('自动纠错开关无效');
    request.repair = repair;
  }
  if (feedback !== undefined) {
    if (!isObject(feedback) || !isText(feedback.question, MAX_PROMPT) || !isText(feedback.reason, 300)) throw new Error('上轮反馈无效');
    request.feedback = { question: feedback.question, reason: feedback.reason };
  }
  if (view === undefined) return request;
  if (isObject(view) && view.source === 'diagram') {
    request.view = readDiagramView(view);
    return request;
  }
  if (!isObject(view) || (view.source !== 'daily' && view.source !== 'channel' && view.source !== 'custom') || !isLabels(view.selection)) throw new Error('图表上下文无效');
  const parsed = readChart(view.chart);
  const chart = view.source === 'custom' ? parsed : orderChart(view.source, parsed.labels, parsed.mark);
  if (!view.selection.every((label) => chart.labels.includes(label))) throw new Error('选区超出当前图');
  request.view = { chart, source: view.source, selection: view.selection };
  if (calculate === true) request.calculate = true;
  if (view.detail !== undefined) {
    if (view.source === 'custom') throw new Error('自定义图不支持订单联动或分流');
    request.view.detail = readDetail(view.detail);
  }
  return request;
}

export function resolveChart(args: unknown, view?: View): { view: View; caption: string } {
  // 先拦截明确缺测，不能因为同时漏了单位、图形等字段就让模型自动补值。
  if (isObject(args)) checkMissingValues(args.series);
  if (!isObject(args) || !isMark(args.mark) || typeof args.scope !== 'string' || !['all', 'selection', 'current'].includes(args.scope)) throw new ChartActionError('绘图动作无效。请指定 mark（line、bar、area）和 scope（all、selection、current）。');
  const { source, mark, scope, days } = args;
  let result: View;
  if (source === 'custom') {
    result = { source, chart: readChart(args), selection: [] };
  } else {
    const selected = view?.selection ?? [];
    const dates = Array.isArray(days) && !days.length ? undefined : days;
    if (dates !== undefined && (!isLabels(dates) || !dates.every((day) => week.includes(day)))) throw new ChartActionError('指定日期无效。请用周一至周日中不重复的日期。');
    if (scope === 'selection' && !selected.length) throw new ChartActionError('没有选区。请用 scope=all 和 days 指定订单日期，或先在图上框选。');
    const kind = source === 'current' ? view?.source : source;
    let chart: ChartData;
    if (kind === 'custom' && view) {
      if (dates) throw new ChartActionError('自定义数据不使用订单日期。请省略 days。');
      const data = view.chart;
      const indexes = data.labels.map((_, i) => i).filter((i) => scope !== 'selection' || selected.includes(data.labels[i]));
      chart = { ...data, mark, labels: indexes.map((i) => data.labels[i]), series: data.series.map((row) => ({ name: row.name, values: indexes.map((i) => row.values[i]) })) };
      checkCurrentData(args, chart);
    } else if (kind === 'daily' || kind === 'channel') {
      if (scope === 'selection' && (view?.source === 'custom' || !selected.every((label) => week.includes(label)))) throw new ChartActionError('选区标签与订单日期不匹配。请指定订单日期，或先切换到订单图。');
      // 旧调用可能重复列出框选日期。两种范围不一致时，不能悄悄按旧选区作图。
      if (scope === 'selection' && dates && (dates.length !== selected.length || dates.some((day) => !selected.includes(day)))) throw new ChartActionError('指定日期与框选日期冲突。用户明确指定日期时用 scope=all 并传 days，指代框选项时用 scope=selection 并省略 days。');
      const labels = scope === 'selection' ? selected : (dates ?? (scope === 'current' && view && view.source !== 'custom' ? view.chart.labels : week));
      chart = orderChart(kind, labels, mark);
    } else throw new ChartActionError('无法识别数据来源。请指定 daily、channel 或 custom，已有图表时可用 current。');
    const sameDataset = (view?.source === 'custom') === (kind === 'custom');
    const selection = scope === 'current' && !dates && sameDataset ? selected.filter((label) => chart.labels.includes(label)) : [];
    result = { source: kind, chart, selection };
  }
  const detail = resolveDetail(args, result, view);
  if (detail) result.detail = detail;
  return { view: result, caption: result.source === 'custom' ? customCaption(result.chart) : orderCaption(result) };
}

function resolveDetail({ mode, percent }: Record<string, unknown>, result: View, previous?: View): Detail | undefined {
  const current = previous?.detail;
  if (mode === undefined && result.source !== 'custom') mode = current?.type;
  if (percent !== undefined && (mode !== 'dispatch' || !isPercent(percent))) throw new ChartActionError('仅分流模拟可设置一号仓比例。请使用 dispatch，percent 为 0 到 100 的整数。');
  if (mode === undefined || mode === 'single') return;
  if (mode !== 'linked' && mode !== 'dispatch') throw new ChartActionError('图表模式无效。请指定 single、linked 或 dispatch。');
  if (result.source === 'custom') throw new ChartActionError('只有内置订单支持双图联动和分流模拟。请切换到订单图。');
  if (mode === 'dispatch') return { type: mode, percent: percent ?? (current?.type === 'dispatch' ? current.percent : DEFAULT_PERCENT) };

  // 主副图交换后，选区仍来自原先操作的那张图。
  const focus = current?.type === 'linked' ? current.focus : 'main';
  if (!result.selection.length) return { type: mode, focus: 'main' };
  if (previous?.source === result.source) return { type: mode, focus };
  return { type: mode, focus: focus === 'main' ? 'related' : 'main' };
}

// 图注和图形读取同一份数据，避免模型再计算一次。任意指标不一定可加。
function customCaption({ series, labels, unit }: ChartData) {
  if (series.length > 1) return `按 ${labels.length} 个分类对比${series.map((item) => item.name).join('、')}。`;
  const { name, values } = series[0];
  const peak = Math.max(...values);
  const peaks = labels.filter((_, i) => values[i] === peak);
  if (peaks.length !== 1 || labels.length === 1) return `已绘制 ${labels.length} 个分类的${name}。`;
  return `${peaks[0]}的${name}最高，为 ${peak}${unit}。`;
}

function orderCaption(view: View) {
  const { chart, detail, selection } = view;
  if (detail?.type === 'dispatch') {
    const { total, first, second, percent } = dispatchData(view, detail.percent);
    return `${selection.length ? '选中日期' : '可见日期'}共 ${total} 单，模拟分流后，一号仓 ${percent}%（${first} 单），二号仓 ${100 - percent}%（${second} 单）。`;
  }
  if (detail?.type === 'linked') {
    const channels = orderChart('channel', selection.length ? selection : chart.labels, 'bar');
    return '每日订单和分渠道订单已按日期联动。' + (selection.length ? '选中的' : '') + orderSummary(channels);
  }
  return orderSummary(chart);
}

function orderSummary(chart: ChartData) {
  const sums = chart.series.map((item) => item.values.reduce((a, b) => a + b, 0));
  const count = chart.labels.length;
  const period = count === week.length ? '这一周' : count === 1 ? chart.labels[0] : '这 ' + count + ' 天';
  if (sums.length === 2) return `${period}共 ${sums[0] + sums[1]} 单，其中 App ${sums[0]} 单，Web ${sums[1]} 单。`;
  if (count === 1) return `${period}共有 ${sums[0]} 单。`;
  const values = chart.series[0].values;
  const peak = Math.max(...values);
  return `${period}共有 ${sums[0]} 单，${chart.labels[values.indexOf(peak)]}最多，达到 ${peak} 单。`;
}
