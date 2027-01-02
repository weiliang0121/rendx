import { renderAgentChartSVG } from './chart.ts';
import { annotationPoints, chartColors, dimensionText, dimensionWidth, escapeText, pointAnnotation } from './chart-focus.ts';
import { layoutAnnotations, measureObstruction } from './annotation-layout.ts';

import type { ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { LayoutScene, Placement, Point, Rect } from './annotation-layout.ts';
import type { ChartFocus } from './chart-focus.ts';
import type { ChartData } from './protocol.ts';

export type AnnotationMode = 'auto' | 'legacy' | 'plain';
export type LabelRole = 'point' | 'reference' | 'context';

function geometry(session: ChartSession, data: ChartData) {
  const { size, spec } = session.current;
  const { x = 0, y = 0, width, height } = spec.plot;
  const scene: LayoutScene = { width: size.width, plot: { x, y, width, height }, points: [], segments: [], bars: [] };
  const rows = annotationPoints(session, data);
  scene.points = rows.flat();
  if (data.mark === 'bar') {
    const { x: category, y: value, color } = session.chart.scales;
    const thickness = (category.bandwidth?.() ?? 0) * (rows.length > 1 ? (color.bandwidth?.() ?? 1) : 1);
    const zero = y + value.map(0);
    scene.bars = scene.points.map((p) => ({ x: p.x - thickness / 2, y: Math.min(p.y, zero), width: thickness, height: Math.abs(p.y - zero) }));
  } else {
    for (const row of rows) for (let i = 1; i < row.length; i++) scene.segments.push([row[i - 1], row[i]]);
  }
  return { rows, scene };
}

function path(points: Point[]) {
  return points.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join('');
}

// 箭头只沿着原图的相邻线段走。短到无法容纳箭头时保留原线与端点。
function direction(a: Point, b: Point, color: string) {
  const length = Math.hypot(b.y - a.y, b.x - a.x);
  if (length < 29 || a.y === b.y) return '';
  const x = (b.x - a.x) / length,
    y = (b.y - a.y) / length;
  const cx = (a.x + b.x) / 2,
    cy = (a.y + b.y) / 2;
  return `<path data-annotation-arrow="${b.y < a.y ? 'up' : 'down'}" d="M${cx + 5 * x} ${cy + 5 * y}l${-10 * x + 5 * y} ${-10 * y - 5 * x}l${-10 * y} ${10 * x}Z" fill="${color}"/>`;
}

function guide(scene: LayoutScene, rows: Point[][], focus: ChartFocus, chart: ChartData, color: string) {
  if (focus.index === undefined || !focus.reference) return '';
  const { index, series, reference, span } = focus;
  const row = rows[series];
  const a = rows[reference.series][reference.index],
    b = row[index];
  if (series !== reference.series) {
    // 两列只比较同一项，不连接两个类别，以免暗示先后关系。
    if (index !== reference.index || Math.abs(a.y - b.y) < 16) return '';
    const x = (a.x + b.x) / 2;
    return `<path data-annotation-gap="" d="M${a.x} ${a.y}H${x}V${b.y}H${b.x}" stroke="${color}" stroke-opacity=".85" stroke-dasharray="3 3" fill="none" stroke-width="1.5"/>`;
  }
  if (!span && !focus.comparison) return '';
  const from = span?.from ?? reference.index,
    to = span?.to ?? index;
  if (to <= from) return '';
  const { x, y, width, height } = scene.plot;
  const pad = Math.min(14, (width / row.length) * 0.38);
  const left = Math.max(x, row[from].x - pad),
    right = Math.min(x + width, row[to].x + pad);
  const range = span ? `<g data-annotation-range="${from}:${to}"><rect x="${left}" y="${y}" width="${right - left}" height="${height}" rx="4" fill="${color}" opacity=".065"/><path d="M${left} ${y + height - 2}v5H${right}v-5" fill="none" stroke="${color}" stroke-width="1.7"/></g>` : '';
  // 全程变化已有轴下方向标记，不沿整条线重复叠加箭头。
  if (!span || chart.mark === 'bar') return range;
  let arrows = '';
  for (let i = from + 1; i <= to; i++) arrows += direction(row[i - 1], row[i], color);
  return range + arrows;
}

function callout(chart: ChartData, rows: Point[][], palette: string[], position: { series: number; index: number }, role: LabelRole, width: number) {
  const { series, index } = position;
  const label = dimensionText(chart, series, index, Math.min(width - 24, 132));
  const value = chart.series[series].values[index] + (chart.unit ? ' ' + chart.unit : '');
  const w = Math.min(width - 16, 156, Math.max(70, dimensionWidth(label) + 20, Math.ceil(dimensionWidth(value) * 1.15) + 20));
  return { anchor: rows[series][index], width: w, height: 44, label, value, role, color: palette[series] };
}

function badge({ label, value, role, color }: ReturnType<typeof callout>, { box }: Placement, dark: boolean) {
  const { x, y, width, height } = box;
  const primary = role === 'point';
  const paper = dark ? '#171717' : '#fff';
  const fill = primary ? color : paper;
  const ink = primary ? paper : color;
  const fit = dimensionWidth(value) * 1.15 > width - 14 ? ` textLength="${width - 14}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<g data-annotation-label="${role}" font-family="system-ui,sans-serif" text-anchor="middle" fill="${ink}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="7" fill="${fill}" stroke="${color}" stroke-width="1.25"/><text x="${x + width / 2}" y="${y + 16}" font-size="12" font-weight="500">${escapeText(label)}</text><text x="${x + width / 2}" y="${y + 34}" font-size="14" font-weight="650"${fit}>${escapeText(value)}</text></g>`;
}

export function annotationDrawing(session: ChartSession, data: ChartData, dark: boolean, focus: ChartFocus | undefined, mode: AnnotationMode, visible?: readonly LabelRole[]) {
  const boxes: Rect[] = [];
  if (mode === 'plain' || focus?.index === undefined) return { markup: '', extraTop: 0, boxes, obstruction: { points: 0, segments: 0, bars: 0, overlaps: 0 } };
  const { rows, scene } = geometry(session, data);
  function finish(markup: string, extraTop = 0) {
    return { markup, extraTop, boxes, obstruction: measureObstruction(scene, boxes) };
  }
  if (mode === 'legacy' || focus.goal !== undefined) return finish(pointAnnotation(session, data, dark, focus, (box) => boxes.push(box)));

  const { index, series, span, reference } = focus;
  const palette = chartColors(dark, focus);
  const labels = [callout(data, rows, palette, { index, series }, 'point', scene.width)];
  if (reference) labels.push(callout(data, rows, palette, reference, 'reference', scene.width));
  if (span && span.to !== index && span.to !== reference?.index) labels.push(callout(data, rows, palette, { index: span.to, series }, 'context', scene.width));
  // 标签可以省略。端点、对照和区间仍来自完整焦点，不能跟着标签一起消失。
  const shown = visible ? labels.filter(({ role }) => visible.includes(role)) : labels;
  const { placements, extraTop } = layoutAnnotations(scene, shown);
  const paper = dark ? '#171717' : '#fff';
  let lines = '',
    markers = '',
    badges = '';
  placements.forEach((placement, i) => {
    const { box, leader } = placement;
    boxes.push(box);
    const { color, role } = shown[i];
    const d = path(leader);
    lines += `<g data-annotation-leader="${role}" fill="none" stroke-linejoin="round"><path d="${d}" stroke="${paper}" stroke-opacity=".85" stroke-width="3.6"/><path d="${d}" stroke="${color}" stroke-width="1.25"/></g>`;
    badges += badge(shown[i], placement, dark);
  });
  for (const { color, anchor, role } of labels) {
    const r = role === 'point' ? 5 : 4;
    markers += `<circle data-annotation-anchor="${role}" cx="${anchor.x}" cy="${anchor.y}" r="${r + 1}" fill="${paper}" stroke="${color}" stroke-width="1.75"/>`;
    if (role === 'point') markers += `<circle cx="${anchor.x}" cy="${anchor.y}" r="3.25" fill="${color}"/>`;
  }
  const behind = guide(scene, rows, focus, data, palette[series]);
  return finish(behind + lines + markers + badges, extraTop);
}

export type AnnotationReport = ReturnType<typeof annotationDrawing>;

export function renderAnnotationStudy(chart: ChartData, focus: ChartFocus | undefined, size: { width: number; height: number }, dark: boolean, mode: AnnotationMode) {
  let report!: AnnotationReport;
  const svg = renderAgentChartSVG(chart, [], dark, size, mode === 'plain' ? undefined : focus, undefined, {
    annotate(session, data, theme, active) {
      report = annotationDrawing(session, data, theme, active, mode);
      return report;
    },
  });
  return { svg, ...report };
}
