import { describeStep, isSession, selectView, viewError } from './session';

import type { Detail, View } from './protocol';
import type { ChartAction } from './session';

export interface FigureState {
  view: View;
  table: boolean;
  relatedTable: boolean;
}

export interface ReplayFrame extends FigureState {
  step: number;
  figure: number;
  active: number | null;
  label: string;
}

function copyDetail(detail?: Detail): Detail | undefined {
  if (detail?.type === 'linked') return { type: 'linked', focus: detail.focus };
  if (detail?.type === 'dispatch') return { type: 'dispatch', percent: detail.percent };
}

export function reduceFigure(state: FigureState, action: ChartAction): FigureState {
  const { view, table, relatedTable } = state;
  switch (action.type) {
    case 'select':
      return { view: selectView(view, action.labels, action.panel), table, relatedTable };
    case 'detail':
      // 离开联动模式时卡片会卸载副图，重新进入时默认显示图形。
      return { view: { ...view, detail: copyDetail(action.detail) }, table, relatedTable: action.detail?.type === 'linked' && relatedTable };
    case 'table':
      return action.panel === 'related' ? { view, table, relatedTable: action.open } : { view, table: action.open, relatedTable };
    case 'export':
      return state;
  }
}

// 只复制绘图字段，避免把对话上下文、模型记录或未知字段带进报告。
function copyView(view: View): View {
  const error = viewError(view);
  if (error) throw new Error(error);
  const { source, chart, selection, detail } = view;
  const { title, unit, mark, labels, series } = chart;
  const snapshot = { title, unit, mark, labels: [...labels], series: series.map(({ name, values }) => ({ name, values: [...values] })) };
  return { source, chart: snapshot, selection: [...selection], detail: copyDetail(detail) };
}

const MAX_EVENTS = 1000;
const MAX_FRAMES = 300;
const MAX_FRAME_BYTES = 2 * 1024 * 1024;

export function projectSession(input: unknown): ReplayFrame[] {
  if (input && typeof input === 'object' && 'events' in input && Array.isArray(input.events) && input.events.length > MAX_EVENTS) throw new Error('会话事件过多。');
  if (!isSession(input)) throw new Error('会话格式无效。');

  const frames: ReplayFrame[] = [];
  const figures: FigureState[] = [];
  let active: number | null = null;
  // 同一张大图反复切表也会写出完整快照，按最终 JSON 的大小限制投影。
  const encoder = new TextEncoder();
  let bytes = 2;
  function capture(step: number, figure: number, label: string) {
    const frame = { step, figure, active, label, ...figures[figure] };
    bytes += encoder.encode(JSON.stringify(frame)).length + (frames.length ? 1 : 0);
    if (frames.length >= MAX_FRAMES || bytes > MAX_FRAME_BYTES) throw new Error('重放帧过多或数据过大。');
    frames.push(frame);
  }
  function attach(step: number, view: View, activate: boolean, figure = figures.length, label = view.chart.title) {
    figures[figure] = { view: copyView(view), table: false, relatedTable: false };
    if (activate) active = figure;
    capture(step, figure, label);
  }

  if (input.initial.view) attach(0, input.initial.view, true);
  for (const [index, event] of input.events.entries()) {
    const step = index + 1;
    switch (event.type) {
      case 'ask':
        // 发问时记住所选图，不单独生成帧。重试沿用旧问题，不改变当前焦点。
        if (event.target && !event.retry) active = event.target.figure;
        break;
      case 'answer':
        if (event.status === 'ok' && event.view) attach(step, event.view, event.activate !== false, event.replace?.figure, describeStep(event));
        break;
      case 'select':
      case 'detail':
      case 'table': {
        const { figure } = event;
        figures[figure] = reduceFigure(figures[figure], event);
        if (event.type !== 'table') active = figure;
        capture(step, figure, describeStep(event) ?? figures[figure].view.chart.title);
        break;
      }
    }
  }
  if (!frames.length) throw new Error('会话中没有可重放的图表。');
  return frames;
}
