import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

import { readDiagramView } from './diagram-spec';
import { figureTitle, orderChart, orders, readClarification } from './protocol';

import type { FigureSnapshot, FigureTarget } from '@weiliang0121/rendx-runtime';
import type { ChartData, Detail, FigureView, ModelTrace, View } from './protocol';

export type { FigureTarget };

export interface Question {
  type: 'ask';
  at: number;
  text: string;
  skill: boolean;
  repair?: boolean;
  view?: FigureView;
  target?: FigureTarget;
  retry?: boolean;
}

export interface Answer {
  type: 'answer';
  at: number;
  status: 'ok' | 'stopped' | 'error';
  text: string;
  modelText: string;
  trace: ModelTrace;
  elapsedMs: number;
  firstTextMs?: number;
  view?: FigureView;
  replace?: FigureTarget;
  activate?: boolean;
  error?: string;
  feedback?: string;
}

export type ChartAction = { type: 'select'; labels: string[]; panel?: 'main' | 'related' } | { type: 'detail'; detail?: Detail } | { type: 'table'; open: boolean; panel?: 'main' | 'related' } | { type: 'export'; panel?: 'main' | 'related' | 'dispatch' };
export type SessionEvent = Question | Answer | (ChartAction & { at: number; figure: number }) | { type: 'skill'; at: number; enabled: boolean };

export interface Session {
  version: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  initial: { answer: string; view?: FigureView };
  skill: boolean;
  events: SessionEvent[];
}

export function createSession(initial: Session['initial'], skill: boolean): Session {
  const now = Date.now();
  return { version: 1, id: crypto.randomUUID(), createdAt: now, updatedAt: now, initial, skill, events: [] };
}

export function sessionTitle(session: Session) {
  const question = session.events.find((e): e is Question => e.type === 'ask');
  return question?.text.trim().replace(/\s+/g, ' ').slice(0, 60) || (session.initial.view && figureTitle(session.initial.view)) || '新对话';
}

export function describeStep(event?: SessionEvent) {
  if (!event) return '开始对话';
  switch (event.type) {
    case 'ask':
      return (event.retry ? '重试 · ' : '提问 · ') + event.text;
    case 'answer':
      if (event.status === 'ok' && event.trace.tool?.name === 'ask_clarification') return '澄清问题';
      if (event.replace && event.view) return '更新图 ' + (event.replace.figure + 1) + ' · ' + figureTitle(event.view);
      return event.status === 'ok' ? (event.view && figureTitle(event.view)) || '文字回复' : event.error;
    case 'select':
      return event.labels.length ? '选中 ' + event.labels.join('、') : '清除选区';
    case 'detail':
      return event.detail?.type === 'dispatch' ? '分流模拟 · 一号仓 ' + event.detail.percent + '%' : event.detail ? '双图联动' : '返回单图';
    case 'table':
      return event.open ? '查看数据' : '返回图表';
    case 'export':
      return '导出 SVG';
    case 'skill':
      return event.enabled ? '启用 Skill' : '关闭 Skill';
  }
}

// 缓存可能来自旧版本或被中途改写。校验事件次序与图表引用，恢复时只读数据。
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function labels(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 48 && !value.includes(undefined) && value.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 32) && new Set(value).size === value.length;
}
function validDetail(value: unknown): value is Detail {
  if (!record(value)) return false;
  if (value.type === 'linked') return value.focus === 'main' || value.focus === 'related';
  return value.type === 'dispatch' && typeof value.percent === 'number' && Number.isInteger(value.percent) && value.percent >= 0 && value.percent <= 100;
}
function hasViewShape(value: unknown): value is FigureView {
  if (record(value) && value.source === 'diagram') {
    try {
      readDiagramView(value);
      return true;
    } catch {
      return false;
    }
  }
  if (!record(value) || (value.source !== 'daily' && value.source !== 'channel' && value.source !== 'custom') || !record(value.chart) || !labels(value.selection)) return false;
  const { title, unit, labels: categories, series, mark } = value.chart;
  if (value.detail !== undefined && (value.source === 'custom' || !validDetail(value.detail))) return false;
  if (typeof title !== 'string' || typeof unit !== 'string' || (mark !== 'bar' && mark !== 'line' && mark !== 'area')) return false;
  if (!labels(categories) || !categories.length || value.selection.some((label) => !categories.includes(label))) return false;
  if (value.source !== 'custom' && categories.some((day) => !orders.some((row) => row.day === day))) return false;
  if (!Array.isArray(series) || !series.length || series.length > 4) return false;
  for (const row of series) {
    if (!record(row) || typeof row.name !== 'string' || !Array.isArray(row.values) || row.values.length !== categories.length) return false;
    for (const n of row.values) if (!Number.isFinite(n) || Math.abs(n) > 1e15) return false;
  }
  return true;
}

// 允许按原顺序筛掉分类，保留各系列与对应数值。相同分类数时即为完整数据比较。
function containsData(previous: ChartData, next: ChartData) {
  if (previous.title !== next.title || previous.unit !== next.unit || previous.series.length !== next.series.length) return false;
  let index = -1;
  return next.labels.every((label, i) => {
    index = previous.labels.indexOf(label, index + 1);
    return index >= 0 && next.series.every(({ name, values }, j) => previous.series[j].name === name && previous.series[j].values[index] === values[i]);
  });
}

// 旧会话按原结构读取；新回复和跨宿主重放还要核对绘图工具的文本限制与本地订单。
export function viewError(view: FigureView) {
  if (view.source === 'diagram') return;
  const { source, chart } = view;
  const { title, unit, labels, series, mark } = chart;
  if (title.length > 60 || !title.trim() || unit.length > 12 || labels.some((label) => !label.trim())) return '图表标题、单位或标签无效。';
  const names = series.map(({ name }) => name);
  if (names.some((name) => name.length > 32 || !name.trim()) || new Set(names).size !== names.length) return '图表系列名称无效。';
  if (source !== 'custom' && !containsData(orderChart(source, labels, mark), chart)) return '图表与内置订单数据不一致。';
}

export function validView(value: unknown): value is FigureView {
  return hasViewShape(value) && !viewError(value);
}

/** 比较已通过 validView 校验的两张图是否属于同一份数据。 */
export function canReplaceView(previous: FigureView, next: FigureView): boolean {
  if (previous.source === 'diagram' || next.source === 'diagram') return previous.source === next.source;
  if ((previous.source === 'custom') !== (next.source === 'custom')) return false;
  return previous.source !== 'custom' || previous.chart === next.chart || containsData(previous.chart, next.chart);
}

function sameView(a: FigureView, b: FigureView) {
  // 规范字段顺序，保留参与者和消息的原始顺序。
  if (a.source === 'diagram' || b.source === 'diagram') return a.source === b.source && JSON.stringify(readDiagramView(a)) === JSON.stringify(readDiagramView(b));
  if (a.source !== b.source || a.chart.mark !== b.chart.mark || a.chart.labels.length !== b.chart.labels.length || !containsData(a.chart, b.chart)) return false;
  if (a.selection.length !== b.selection.length || a.selection.some((label, i) => label !== b.selection[i])) return false;
  if (a.detail?.type === 'linked') return b.detail?.type === 'linked' && a.detail.focus === b.detail.focus;
  if (a.detail?.type === 'dispatch') return b.detail?.type === 'dispatch' && a.detail.percent === b.detail.percent;
  return !b.detail;
}

export function selectView(view: View, selection: string[], panel: 'main' | 'related' = 'main'): View {
  const detail = view.detail?.type === 'linked' ? { type: 'linked' as const, focus: panel } : view.detail;
  return { ...view, selection: [...selection], detail };
}

function validTarget(value: unknown): value is FigureTarget {
  return record(value) && typeof value.figure === 'number' && Number.isSafeInteger(value.figure) && value.figure >= 0 && typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision >= 0;
}

function sameTarget(a: FigureTarget, b: FigureTarget) {
  return a.figure === b.figure && a.revision === b.revision;
}

function validDrawingTool(value: unknown) {
  return record(value) && (value.name === 'draw_chart' || value.name === 'draw_diagram') && typeof value.arguments === 'string';
}

function optionalUsage(value: unknown) {
  return value === undefined || (record(value) && [value.input, value.output, value.total].every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0));
}

export function validTrace(value: unknown): value is ModelTrace {
  if (!record(value) || typeof value.model !== 'string' || typeof value.skill !== 'boolean') return false;
  const { tool, usage, repair } = value;
  if (!optionalUsage(usage)) return false;
  if (record(tool) && tool.name === 'ask_clarification') {
    return repair === undefined && typeof tool.arguments === 'string' && !!readClarification({ name: tool.name, arguments: tool.arguments });
  }
  if (tool !== undefined && !validDrawingTool(tool)) return false;
  if (repair === undefined) return true;
  return record(repair) && validDrawingTool(repair.tool) && typeof repair.reason === 'string' && !!repair.reason.trim() && repair.reason.length <= 300 && optionalUsage(repair.usage);
}

// 纠错只能提交同一个工具生成的图。中途取消或失败可只留下首次调用。
export function matchesRepair(trace: ModelTrace, view: unknown) {
  if (!trace.repair) return true;
  if (!validView(view)) return false;
  const tool = view.source === 'diagram' ? 'draw_diagram' : 'draw_chart';
  return trace.repair.tool.name === tool && trace.tool?.name === tool;
}

export function isSession(value: unknown): value is Session {
  if (!record(value) || value.version !== 1 || typeof value.id !== 'string' || !value.id || !Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt) || typeof value.skill !== 'boolean' || !record(value.initial) || typeof value.initial.answer !== 'string' || !Array.isArray(value.events)) return false;
  // v1 初始图和追加图只核对结构，指定版本的提问和更新才要求符合现行数据规则。
  const figures = createFigureRuntime<FigureView>({ canUpdate: canReplaceView });
  if (value.initial.view !== undefined) {
    if (!hasViewShape(value.initial.view) || !figures.apply({ type: 'append', state: value.initial.view }).ok) return false;
  }
  let waiting = false;
  let failed = false;
  let repair = false;
  let baseline: FigureSnapshot<FigureView> | undefined;
  for (const step of value.events) {
    if (!record(step) || !Number.isFinite(step.at)) return false;
    if ((step.target !== undefined && step.type !== 'ask') || (step.replace !== undefined && step.type !== 'answer')) return false;
    switch (step.type) {
      case 'ask':
        if (waiting || typeof step.text !== 'string' || !step.text.trim() || typeof step.skill !== 'boolean' || (step.retry !== undefined && (step.retry !== true || !failed))) return false;
        if (step.repair !== undefined && typeof step.repair !== 'boolean') return false;
        repair = step.repair === true;
        if (step.target !== undefined) {
          if (!validTarget(step.target) || !validView(step.view)) return false;
          // 重试沿用原问题快照。即便视图看起来一样，也不能把基线改成等待期间的新版本。
          if (!step.retry) {
            const result = figures.apply({ type: 'focus', figure: step.target.figure });
            if (!result.ok) return false;
            baseline = result.snapshot;
          }
          if (!baseline || !sameTarget(step.target, baseline.target) || !sameView(step.view, baseline.state)) return false;
        } else {
          if ((step.retry && baseline) || (step.view !== undefined && !hasViewShape(step.view))) return false;
          baseline = undefined;
        }
        waiting = true;
        break;
      case 'answer':
        if (!waiting || (step.status !== 'ok' && step.status !== 'stopped' && step.status !== 'error') || typeof step.text !== 'string' || typeof step.modelText !== 'string' || !validTrace(step.trace) || !Number.isFinite(step.elapsedMs)) return false;
        if ((step.error !== undefined && typeof step.error !== 'string') || (step.feedback !== undefined && typeof step.feedback !== 'string') || (step.firstTextMs !== undefined && !Number.isFinite(step.firstTextMs))) return false;
        if (step.trace.repair && (!repair || (step.status === 'ok' && !matchesRepair(step.trace, step.view)))) return false;
        if (step.trace.tool?.name === 'ask_clarification' && (step.view !== undefined || (step.status === 'ok' && (step.text !== readClarification(step.trace.tool) || step.modelText !== step.text)))) return false;
        waiting = false;
        failed = step.status !== 'ok';
        if (step.replace !== undefined) {
          if (failed || !validView(step.view) || typeof step.activate !== 'boolean' || !baseline || !validTarget(step.replace) || !sameTarget(step.replace, baseline.target)) return false;
          if (!figures.apply({ type: 'update', target: step.replace, state: step.view, activate: step.activate }).ok) return false;
        } else if (step.view !== undefined) {
          if (failed || !hasViewShape(step.view) || typeof step.activate !== 'boolean') return false;
          if (!figures.apply({ type: 'append', state: step.view, activate: step.activate }).ok) return false;
        }
        break;
      case 'select':
      case 'table':
      case 'detail':
      case 'export': {
        if (typeof step.figure !== 'number') return false;
        const current = figures.get(step.figure);
        if (!current) return false;
        const { target, state: figure } = current;
        if (figure.source === 'diagram') {
          if (step.panel !== undefined && step.panel !== 'main') return false;
          if (step.type === 'export') break;
          if (step.type !== 'table' || typeof step.open !== 'boolean') return false;
          if (!figures.apply({ type: 'update', target, state: figure, activate: false }).ok) return false;
          break;
        }
        // 旧记录没有 panel 字段，默认来自主图。
        if (step.type !== 'detail' && step.panel !== undefined && step.panel !== 'main') {
          const related = step.panel === 'related' && figure.detail?.type === 'linked';
          const dispatch = step.panel === 'dispatch' && figure.detail?.type === 'dispatch' && step.type === 'export';
          if (!related && !dispatch) return false;
        }
        if (step.type === 'export') break;
        let state = figure;
        if (step.type === 'detail') {
          if (figure.source === 'custom' || (step.detail !== undefined && !validDetail(step.detail))) return false;
          state = { ...figure, detail: step.detail };
        } else if (step.type === 'select') {
          if (!labels(step.labels) || !step.labels.every((s) => figure.chart.labels.includes(s))) return false;
          state = selectView(figure, step.labels, step.panel === 'related' ? 'related' : 'main');
        } else if (typeof step.open !== 'boolean') return false;
        if (!figures.apply({ type: 'update', target, state, activate: step.type !== 'table' }).ok) return false;
        break;
      }
      case 'skill':
        if (typeof step.enabled !== 'boolean') return false;
        break;
      default:
        return false;
    }
  }
  // 页面关闭可能早于回复，保留问题但不自动重发。
  return true;
}
