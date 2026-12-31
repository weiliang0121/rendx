import { orderChart } from './protocol';
import { describeStep, isSession } from './session';

import type { ChartData, Detail, View } from './protocol';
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
    case 'select': {
      const detail: Detail | undefined = view.detail?.type === 'linked' ? { type: 'linked', focus: action.panel ?? 'main' } : view.detail;
      return { view: { ...view, selection: [...action.labels], detail }, table, relatedTable };
    }
    case 'detail':
      // 离开联动模式时卡片会卸载副图，重新进入时默认显示图形。
      return { view: { ...view, detail: copyDetail(action.detail) }, table, relatedTable: action.detail?.type === 'linked' && relatedTable };
    case 'table':
      return action.panel === 'related' ? { view, table, relatedTable: action.open } : { view, table: action.open, relatedTable };
    case 'export':
      return state;
  }
}

function matchesOrders(chart: ChartData, expected: ChartData) {
  if (chart.title !== expected.title || chart.unit !== expected.unit || chart.series.length !== expected.series.length) return false;
  if (expected.labels.some((label, i) => label !== chart.labels[i])) return false;
  return expected.series.every(({ name, values }, i) => {
    const row = chart.series[i];
    return row?.name === name && values.every((value, j) => value === row.values[j]);
  });
}

// 只复制绘图字段。自定义图遵循绘图工具的文本限制，内置图还必须与本地订单逐项一致。
function copyView({ source, chart, selection, detail }: View): View {
  const { title, unit, mark, labels, series } = chart;
  if (title.length > 60 || !title.trim() || unit.length > 12 || labels.some((label) => !label.trim())) throw new Error('图表标题、单位或标签无效。');
  const names = series.map(({ name }) => name);
  if (names.some((name) => name.length > 32 || !name.trim()) || new Set(names).size !== names.length) throw new Error('图表系列名称无效。');
  if (source !== 'custom' && !matchesOrders(chart, orderChart(source, labels, mark))) throw new Error('图表与内置订单数据不一致。');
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
  function attach(step: number, view: View, activate: boolean) {
    const figure = figures.length;
    figures.push({ view: copyView(view), table: false, relatedTable: false });
    if (activate) active = figure;
    capture(step, figure, view.chart.title);
  }

  if (input.initial.view) attach(0, input.initial.view, true);
  for (const [index, event] of input.events.entries()) {
    const step = index + 1;
    switch (event.type) {
      case 'answer':
        if (event.status === 'ok' && event.view) attach(step, event.view, event.activate !== false);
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
