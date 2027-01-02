import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

import { readDiagramView } from './diagram-spec';
import { figureTitle } from './protocol';
import { canReplaceView, describeStep, isSession, selectView, viewError } from './session';

import type { FigureEvent, FigureSnapshot, FigureTarget } from '@weiliang0121/rendx-runtime';
import type { Detail, FigureView } from './protocol';
import type { ChartAction } from './session';

export interface FigureState {
  view: FigureView;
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
  if (view.source === 'diagram') {
    if (action.type === 'table' && action.panel !== 'related') return { ...state, table: action.open };
    if (action.type === 'export' && (!action.panel || action.panel === 'main')) return state;
    throw new Error('配图只支持查看关系和导出。');
  }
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

// 对话页和离线报告把同一组操作映射到 Runtime。卡片和订单规则留在宿主。
export function createAgentFigures() {
  const runtime = createFigureRuntime<FigureState>({
    canUpdate: (current, next) => canReplaceView(current.view, next.view),
  });
  function apply(event: FigureEvent<FigureState>) {
    const result = runtime.apply(event);
    if (!result.ok) throw new Error('无法应用图表事件（' + result.reason + '）。');
    return result.snapshot;
  }
  const initial = (view: FigureView): FigureState => ({ view, table: false, relatedTable: false });
  return {
    get active() {
      return runtime.active;
    },
    focus(figure: number) {
      return apply({ type: 'focus', figure });
    },
    preview(target: FigureTarget, view: FigureView) {
      return runtime.preview({ type: 'update', target, state: initial(view), requireActive: true });
    },
    draw(view: FigureView, activate = true, target?: FigureTarget) {
      const state = initial(view);
      return apply(target ? { type: 'update', target, state, activate } : { type: 'append', state, activate });
    },
    interact(event: Exclude<ChartAction, { type: 'export' }> & { figure: number }) {
      const current = runtime.get(event.figure)!;
      return apply({ type: 'update', target: current.target, state: reduceFigure(current.state, event), activate: event.type !== 'table' });
    },
  };
}

// 只复制绘图字段，避免把对话上下文、模型记录或未知字段带进报告。
function copyView(view: FigureView): FigureView {
  if (view.source === 'diagram') return readDiagramView(view);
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
  const figures = createAgentFigures();
  // 同一张大图反复切表也会写出完整快照，按最终 JSON 的大小限制投影。
  const encoder = new TextEncoder();
  let bytes = 2;
  function capture(step: number, { target, state }: FigureSnapshot<FigureState>, label = figureTitle(state.view)) {
    const frame = { step, figure: target.figure, active: figures.active?.target.figure ?? null, label, ...state };
    bytes += encoder.encode(JSON.stringify(frame)).length + (frames.length ? 1 : 0);
    if (frames.length >= MAX_FRAMES || bytes > MAX_FRAME_BYTES) throw new Error('重放帧过多或数据过大。');
    frames.push(frame);
  }
  if (input.initial.view) capture(0, figures.draw(copyView(input.initial.view)));
  for (const [index, event] of input.events.entries()) {
    const step = index + 1;
    switch (event.type) {
      case 'ask':
        // 重试的 target 是旧问题的图。只恢复另行记录的菜单焦点，旧档沿用上一步。
        if (event.retryFocus) figures.focus(event.retryFocus.figure);
        else if (event.target && !event.retry) figures.focus(event.target.figure);
        break;
      case 'answer':
        if (event.status === 'ok' && event.view) capture(step, figures.draw(copyView(event.view), event.activate, event.replace), describeStep(event));
        break;
      case 'select':
      case 'detail':
      case 'table':
        capture(step, figures.interact(event), describeStep(event));
        break;
    }
  }
  if (!frames.length) throw new Error('会话中没有可重放的图表。');
  return frames;
}
