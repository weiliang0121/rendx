import { createChartSession, estimateTextWidth, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { escapeText } from './chart-focus.ts';
import { inks } from './figure-svg.ts';
import { degrees } from './hourly-format.ts';

import type { ChartLayerSpec, ChartRequest } from '@weiliang0121/rendx-chart-plugin';

export interface PatternPlot {
  labels: string[];
  values: number[];
  unit: string;
  /** 按原始时间顺序编号，从 0 开始，包含首尾。 */
  start: number;
  end: number;
  boundary: number;
  boundaryLabel: string;
}

export type PatternMark = 'line' | 'bar' | 'area';

const HEIGHT = 252;
const FONT = 'system-ui, sans-serif';

function reading(value: number, unit: string) {
  return unit === '℃' ? degrees(value) : String(value);
}

// 标签只占自己的时间列。长数字在列内压缩，读数和界限都不按刻度精度舍入。
function fit(text: string, size: number, width: number) {
  return estimateTextWidth(text, size) > width ? ` textLength="${width}" lengthAdjust="spacingAndGlyphs"` : '';
}

// 估算标签左右边缘处的线段高度，选离点近的一侧。柱形只在柱端外放读数。
function labelY(cy: number, limit: number, neighbors: number[], fraction: number, above: boolean, frame: { y: number; height: number }) {
  function distance(direction: number) {
    let offset = 17;
    for (const neighbor of neighbors) offset = Math.max(offset, direction * (neighbor - cy) * fraction + 11);
    if (Math.abs(cy + direction * offset - limit) < 11) offset = Math.abs(cy - limit) + 11;
    return offset;
  }
  const side = above ? -1 : 1;
  const first = distance(side);
  const other = distance(-side);
  const alternative = cy - side * other;
  if (neighbors.length && other + 4 < first && alternative >= frame.y && alternative <= frame.y + frame.height) return alternative;
  return cy + side * first;
}

/** 三种图共用时间列。折线放大局部变化，柱长和面积始终从零开始。 */
export function patternFigure(plot: PatternPlot, mark: PatternMark, width: number, dark: boolean): string {
  const { labels, values, unit, start, end, boundary, boundaryLabel } = plot;
  const { paper, muted, rule } = inks(dark);
  const neutral = dark ? '#879da8' : '#78909c';
  const primary = dark ? '#58e0c8' : '#007e6e';
  const selected = (i: number) => i >= start && i <= end;
  const low = Math.min(boundary, ...values);
  const high = Math.max(boundary, ...values);
  const min = mark === 'line' ? low : Math.min(0, low);
  const max = mark === 'line' ? high : Math.max(0, high);
  const pad = (max - min) * 0.21 || 0.5;
  const domain: [number, number] = [min === 0 && low > 0 ? 0 : min - pad, max === 0 && high < 0 ? 0 : max + pad];
  const size = { width, height: HEIGHT };
  const left = Math.max(48, Math.min(100, estimateTextWidth(unit, 12) + 14), ...[low, high].map((value) => Math.ceil(estimateTextWidth(String(value), 12)) + 14));
  const frame = { x: left, y: 36, width: width - left - 8, height: HEIGHT - 68 };
  const children: ChartLayerSpec[] = [];
  if (mark === 'area') children.push({ type: 'area', options: { fill: neutral + '40' } });
  children.push(mark === 'bar' ? { type: 'bar', options: { width: 0.56 } } : { type: 'line', options: { stroke: neutral, strokeWidth: 2 } });
  const request: ChartRequest = {
    data: labels.map((time, i) => ({ time, value: values[i], group: selected(i) ? 'focus' : 'rest' })),
    plot: frame,
    clip: false,
    theme: { base: dark ? 'dark' : 'light', fontFamily: FONT, background: paper, grid: rule, muted, palette: [neutral, primary], colorDomain: ['rest', 'focus'] },
    channels: {
      x: { field: 'time', scale: 'band' },
      y: { field: 'value', scale: { type: 'linear', domain } },
      ...(mark === 'bar' && { color: 'group' }),
    },
    children,
    guides: [
      { type: 'grid', axis: 'y', tick: { count: 5 }, dash: [3, 4] },
      { type: 'axis', axis: 'y', line: { hidden: true }, tickLength: 0, tick: { count: 5 }, label: { offset: 9, fontSize: 12 } },
    ],
  };
  const session = createChartSession(request, { size });
  const scale = session.chart.scales;
  const step = scale.x.step!();
  const x = (i: number) => frame.x + scale.x.map(labels[i]);
  const y = (value: number) => frame.y + scale.y.map(value);
  const positions = values.map(y);
  const limit = y(boundary);
  const legend = `${boundaryLabel} ${reading(boundary, unit)} ${unit}`.trim();
  const right = frame.x + frame.width;
  let overlay = `<text x="${frame.x - 9}" y="17" text-anchor="end" fill="${muted}"${fit(unit, 12, frame.x - 14)}>${escapeText(unit)}</text>
    <line x1="${right - 26}" x2="${right}" y1="17" y2="17" stroke="${muted}" stroke-dasharray="6 4"/>
    <text x="${right - 34}" y="17" text-anchor="end" fill="${muted}"${fit(legend, 12, frame.width - 34)}>${escapeText(legend)}</text>
    <rect x="${x(start) - step * 0.46}" y="${frame.y}" width="${x(end) - x(start) + step * 0.92}" height="${frame.height}" rx="4" fill="${primary}" fill-opacity="0.07"/>
    <line data-boundary="${boundary}" x1="${frame.x}" x2="${right}" y1="${limit}" y2="${limit}" stroke="${muted}" stroke-dasharray="6 4" stroke-opacity="0.72"/>`;
  if (mark !== 'bar' && start !== end) {
    const points = positions.slice(start, end + 1).map((cy, i) => `${x(start + i)},${cy}`);
    overlay += `<polyline points="${points.join(' ')}" fill="none" stroke="${primary}" stroke-width="3"/>`;
  }
  const description = [legend];
  for (const [i, label] of labels.entries()) {
    const cx = x(i);
    overlay += `<text x="${cx}" y="${HEIGHT - 13}" font-size="11" font-weight="${selected(i) ? 700 : 450}" fill="${selected(i) ? primary : muted}"${fit(label, 11, step - 6)}>${escapeText(label)}</text>`;
    if (!selected(i)) continue;
    const value = values[i];
    const cy = positions[i];
    const text = reading(value, unit);
    description.push(`${label} ${text} ${unit}`);
    const neighbors = mark === 'bar' ? [] : [positions[i - 1], positions[i + 1]].filter(Number.isFinite);
    const fraction = Math.min(step - 2, estimateTextWidth(text, 12) + 4) / (2 * step);
    const above = mark === 'line' ? value >= boundary : value > 0 || (value === 0 && high >= -low);
    const top = labelY(cy, limit, neighbors, fraction, above, frame);
    overlay += `<circle data-slot="${i}" cx="${cx}" cy="${cy}" r="4.5" fill="${primary}" stroke="${paper}" stroke-width="1.5"/>
      <text data-reading="${value}" x="${cx}" y="${top}" fill="${primary}" font-weight="650" stroke="${paper}" stroke-width="3" paint-order="stroke"${fit(text, 12, step - 6)}>${text}</text>`;
  }
  const svg = renderChartSVG(session.current.spec, { ...size, description: description.join('，') });
  return svg.replace('</svg>', () => `<g data-pattern-start="${start}" data-pattern-end="${end}" font-family="${FONT}" font-size="12" text-anchor="middle" dominant-baseline="middle">${overlay}</g></svg>`);
}
