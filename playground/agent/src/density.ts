import { annotationDrawing } from './annotation-render.ts';
import { localWindow } from './local-window.ts';

import type { LabelRole } from './annotation-render.ts';
import type { ChartDrawing, ChartFocus } from './chart.ts';
import type { Presentation } from './presentation.ts';
import type { ChartData } from './protocol.ts';

export type { LabelRole };
export type DensityMode = 'compact' | 'adaptive' | 'expanded';

export interface DensityDecision {
  labels: LabelRole[];
  steps: boolean;
  lens: boolean;
  reason: string;
}

export interface DensityScene {
  focus?: ChartFocus;
  drawing: ChartDrawing;
  zoom?: { chart: ChartData; focus: ChartFocus; drawing: ChartDrawing; title: string };
  decision: DensityDecision;
}

// 根据当前宽度估算每项可用空间。阈值只影响解释的详略，不参与寻找极值或比较差额。
const AXIS_SPACE = 56;
const STEP_SPACING = 16;
const LOCAL_SPACING = 48;
const SMALL_CHANGE = 0.1;

function localReason(chart: ChartData, focus: ChartFocus, width: number, expanded: boolean) {
  const { index, reference, span, series } = focus;
  const count = chart.labels.length;
  if (count <= 5 || index === undefined || !reference) return;
  const values = chart.series[series].values;
  const before = Math.abs(values[index] - values[reference.index]);
  if (!before) return;
  if (expanded) return '展开相邻观测值';
  if (width < LOCAL_SPACING * count) return '相邻数据点较密';
  // 主图保留零基线。比较转折两侧较短的一段，避免只看大幅变化的一侧。
  const extent = Math.max(0, ...values) - Math.min(0, ...values);
  const movement = span ? Math.min(before, Math.abs(values[span.to] - values[index])) : before;
  if (chart.mark === 'line' && movement < extent * SMALL_CHANGE) return '变化在全图中较小';
}

function decision(reason: string, labels: LabelRole[] = [], steps = false, lens = false): DensityDecision {
  return { reason, labels, steps, lens };
}

/** 仅读取宿主算出的回答。转折或连续段不成立时，跟随实际返回的首尾比较。 */
export function resolveDensity(result: Presentation, mode: DensityMode, width: number): DensityDecision {
  if (result.format === 'number') return decision('直接给出读数和计算依据。');
  const { focus, chart } = result;
  if (!focus) return decision('按要求只画原值。');
  if (focus.comparison === 'higher') return decision('逐项标出第一列较高的位置，持平不计。');
  if (focus.index === undefined) return decision('保留系列重点。');
  if (mode === 'compact') return decision('保留位置和比较关系，点选查看原值。');
  const pair = result.format === 'pair';
  if (pair && mode === 'adaptive') return decision('副图已有逐项差额，主图只标位置。');
  const kind = pair ? result.brief.primary.insight.kind : result.reading;
  const expanded = mode === 'expanded';
  const room = Math.max(0, width - AXIS_SPACE);
  const steps = kind === 'change' && (expanded || room >= STEP_SPACING * chart.labels.length);
  const local = !pair && (kind === 'turn' || kind === 'swing') ? localReason(chart, focus, room, expanded) : undefined;
  const labels: LabelRole[] = ['point'];
  if (focus.reference && (expanded || kind !== 'turn')) labels.push('reference');
  if (expanded && focus.span && focus.span.to !== focus.index && focus.span.to !== focus.reference?.index) labels.push('context');
  if (expanded) return decision(local ? '展开全部重点值和相邻观测值。' : '显示全部重点值。', labels, steps, !!local);
  if (local) return decision(local + '，放大附近五项。', labels, steps, true);
  if (kind === 'turn') return decision('只标转折点的值，用两侧的点说明方向。', labels);
  if (kind === 'change') return decision(steps ? '标出首尾值和每次变化的方向。' : '数据点过密，保留首尾值，收起逐期方向。', labels, steps);
  if (kind === 'streak') return decision('括号圈出连续区间，只标两端的值。', labels);
  if (kind === 'gap') return decision('标出同一项的两个原值，便于核对差额。', labels);
  if (kind === 'swing') return decision('只比较变化最大的相邻两项。', labels);
  if (kind === 'range') return decision('只标出最高和最低两个位置。', labels);
  return decision('只标出问题指定的一个值。', labels);
}

function drawing(labels?: LabelRole[], localScale = false): ChartDrawing {
  return { localScale, annotate: (session, data, dark, focus) => annotationDrawing(session, data, dark, focus, 'auto', labels) };
}

// 一次决定供屏幕和导出共用，导出时只重新排版，不根据导出的画布宽度更换依据。
export function densityScene(result: Presentation, mode: DensityMode, width: number): DensityScene {
  const decision = resolveDensity(result, mode, width);
  const scene: DensityScene = { decision, drawing: drawing(decision.labels) };
  if (result.format === 'number' || !result.focus) return scene;
  scene.focus = decision.steps ? { ...result.focus, comparison: 'change' } : result.focus;
  if (decision.lens) {
    const { chart, focus } = localWindow(result.chart, result.focus);
    const range = chart.labels[0] + ' — ' + chart.labels[chart.labels.length - 1];
    const scale = chart.mark === 'line' ? '纵轴按局部数值缩放' : '纵轴保留零基线';
    scene.zoom = { chart, focus, drawing: drawing(undefined, true), title: range + ' · ' + scale };
  }
  return scene;
}
