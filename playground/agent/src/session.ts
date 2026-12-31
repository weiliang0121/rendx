import { orders } from './protocol';
import type { Detail, ModelTrace, View } from './protocol';

export interface Question {
  type: 'ask';
  at: number;
  text: string;
  skill: boolean;
  view?: View;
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
  view?: View;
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
  initial: { answer: string; view?: View };
  skill: boolean;
  events: SessionEvent[];
}

export function createSession(initial: Session['initial'], skill: boolean): Session {
  const now = Date.now();
  return { version: 1, id: crypto.randomUUID(), createdAt: now, updatedAt: now, initial, skill, events: [] };
}

export function sessionTitle(session: Session) {
  const question = session.events.find((e): e is Question => e.type === 'ask');
  return question?.text.trim().replace(/\s+/g, ' ').slice(0, 60) || session.initial.view?.chart.title || '新对话';
}

export function describeStep(event?: SessionEvent) {
  if (!event) return '开始对话';
  switch (event.type) {
    case 'ask':
      return (event.retry ? '重试 · ' : '提问 · ') + event.text;
    case 'answer':
      return event.status === 'ok' ? event.view?.chart.title || '文字回复' : event.error;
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
  return Array.isArray(value) && value.length <= 48 && value.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 32) && new Set(value).size === value.length;
}
function validDetail(value: unknown): value is Detail {
  if (!record(value)) return false;
  if (value.type === 'linked') return value.focus === 'main' || value.focus === 'related';
  return value.type === 'dispatch' && typeof value.percent === 'number' && Number.isInteger(value.percent) && value.percent >= 0 && value.percent <= 100;
}
function validView(value: unknown): value is View {
  if (!record(value) || (value.source !== 'daily' && value.source !== 'channel' && value.source !== 'custom') || !record(value.chart) || !labels(value.selection)) return false;
  const { title, unit, labels: categories, series, mark } = value.chart;
  if (value.detail !== undefined && (value.source === 'custom' || !validDetail(value.detail))) return false;
  if (value.source !== 'custom' && (!labels(categories) || categories.some((day) => !orders.some((row) => row.day === day)))) return false;
  return typeof title === 'string' && typeof unit === 'string' && (mark === 'bar' || mark === 'line' || mark === 'area') && labels(categories) && categories.length > 0 && value.selection.every((label) => categories.includes(label)) && Array.isArray(series) && series.length > 0 && series.length <= 4 && series.every((s) => record(s) && typeof s.name === 'string' && Array.isArray(s.values) && s.values.length === categories.length && s.values.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e15));
}
function validTrace(value: unknown): value is ModelTrace {
  if (!record(value) || typeof value.model !== 'string' || typeof value.skill !== 'boolean') return false;
  const { tool, usage } = value;
  return (tool === undefined || (record(tool) && tool.name === 'draw_chart' && typeof tool.arguments === 'string')) && (usage === undefined || (record(usage) && [usage.input, usage.output, usage.total].every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)));
}

export function isSession(value: unknown): value is Session {
  if (!record(value) || value.version !== 1 || typeof value.id !== 'string' || !value.id || !Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt) || typeof value.skill !== 'boolean' || !record(value.initial) || typeof value.initial.answer !== 'string' || !Array.isArray(value.events)) return false;
  const figures: View[] = [];
  if (value.initial.view !== undefined) {
    if (!validView(value.initial.view)) return false;
    figures.push(value.initial.view);
  }
  let waiting = false;
  let failed = false;
  for (const step of value.events) {
    if (!record(step) || !Number.isFinite(step.at)) return false;
    switch (step.type) {
      case 'ask':
        if (waiting || typeof step.text !== 'string' || !step.text.trim() || typeof step.skill !== 'boolean' || (step.retry !== undefined && (step.retry !== true || !failed)) || (step.view !== undefined && !validView(step.view))) return false;
        waiting = true;
        break;
      case 'answer':
        if (!waiting || (step.status !== 'ok' && step.status !== 'stopped' && step.status !== 'error') || typeof step.text !== 'string' || typeof step.modelText !== 'string' || !validTrace(step.trace) || !Number.isFinite(step.elapsedMs)) return false;
        if ((step.error !== undefined && typeof step.error !== 'string') || (step.feedback !== undefined && typeof step.feedback !== 'string') || (step.firstTextMs !== undefined && !Number.isFinite(step.firstTextMs))) return false;
        waiting = false;
        failed = step.status !== 'ok';
        if (step.view !== undefined) {
          if (failed || !validView(step.view) || typeof step.activate !== 'boolean') return false;
          figures.push(step.view);
        }
        break;
      case 'select':
      case 'table':
      case 'detail':
      case 'export': {
        if (typeof step.figure !== 'number' || !Number.isInteger(step.figure) || !figures[step.figure]) return false;
        const figure = figures[step.figure];
        if (step.type === 'detail') {
          if (figure.source === 'custom' || (step.detail !== undefined && !validDetail(step.detail))) return false;
          figures[step.figure] = { ...figure, detail: step.detail };
          break;
        }
        // 旧记录没有 panel 字段，默认来自主图。
        if (step.panel !== undefined && step.panel !== 'main') {
          const related = step.panel === 'related' && figure.detail?.type === 'linked';
          const dispatch = step.panel === 'dispatch' && figure.detail?.type === 'dispatch' && step.type === 'export';
          if (!related && !dispatch) return false;
        }
        if (step.type === 'select' && (!labels(step.labels) || !step.labels.every((s) => figure.chart.labels.includes(s)))) return false;
        if (step.type === 'table' && typeof step.open !== 'boolean') return false;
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
