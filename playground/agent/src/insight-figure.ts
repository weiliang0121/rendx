import { estimateTextWidth, linearScale } from '@weiliang0121/rendx-chart-plugin';

import { chartColors, renderAgentChartSVG } from './chart';
import { goalColor } from './chart-focus';
import { inks, namespace, svgElement, text } from './figure-svg';
import { READINGS } from './insight';
import { difference } from './insight-timeline';

import type { InsightFigure as Figure } from './insight';
import type { ChartFocus } from './chart-focus';

// 读法可能因没有转折或连续区间而回到首尾比较。屏幕和导出都按实际解读标注。
export function insightChartFocus({ insight, focus }: Figure): ChartFocus {
  return insight.kind === 'change' ? { ...focus, comparison: 'change' } : focus;
}

// 转折看三次观测，两次变化。短区间展开每一行，长区间保留端点和净变化。
function intervalEvidence({ view, focus, insight }: Figure, dark: boolean) {
  const { labels, series, unit } = view.chart;
  const { from, to } = focus.span!;
  const values = series[0].values;
  const { ink, muted, rule, paper } = inks(dark);
  const color = chartColors(dark, focus)[0];
  const heading = insight.kind === 'turn' ? '转折前后' : '逐期变化';
  const svg = svgElement('svg', { viewBox: '0 0 252 214', role: 'img', 'font-family': 'system-ui, sans-serif' });
  const description = [heading];
  svg.append(text(heading, 1, 16, muted, 14, 148, 550), text('较上期', 251, 16, muted, 13, 90, 450, true));
  const amount = (v: number) => String(v) + (unit ? ' ' + unit : '');
  const y = (i: number) => 52 + ((i - from) * 139) / (to - from);
  svg.append(svgElement('path', { d: 'M7 ' + y(from) + 'V' + y(to), stroke: rule, 'stroke-width': 2 }));
  for (let i = from; i <= to; i++) {
    const active = i === focus.index;
    const offset = y(i);
    const delta = i === from ? 0 : difference(values[i], values[i - 1]);
    const sign = delta < 0 ? '−' : '+';
    const step = i === from ? '—' : sign + Math.abs(delta);
    const raw = amount(values[i]);
    description.push(labels[i], raw);
    if (i > from) description.push('较上期' + step + unit);
    svg.append(svgElement('circle', { cx: 7, cy: offset, r: active ? 5.5 : 4.5, stroke: color, 'stroke-width': 1.8, fill: active ? color : paper }), text(labels[i], 22, offset + 5, active ? color : ink, 14, 70, active ? 650 : 450), text(raw, 177, offset + 5, ink, 16, 78, 600, true), text(step, 251, offset + 5, i === from ? muted : color, 15, 64, 550, true));
  }
  svg.setAttribute('aria-label', description.join('，'));
  return svg;
}

// 两个数值在同一个零点上比较。采用和主图相同的填充与描边，负数向左延伸。
export function evidenceFigure(figure: Figure, dark: boolean) {
  const { view, focus, insight } = figure;
  if (focus.span && focus.span.to - focus.span.from <= 4) return intervalEvidence(figure, dark);
  const { ink, muted, rule } = inks(dark);
  const { unit } = view.chart;
  const { base, value, delta, baseLabel, valueLabel, kind } = insight;
  const palette = chartColors(dark, focus);
  const low = Math.min(0, base, value);
  const high = Math.max(0, base, value);
  const scale = linearScale({ domain: [low, low === high ? 1 : high], range: [2, 250] });
  const zero = scale.map(0);
  const heading = kind === 'goal' ? '目标与末期' : kind === 'gap' ? view.chart.labels[focus.index] + ' · 同项对比' : kind === 'range' ? '最低与最高' : kind === 'change' ? '起点与终点' : '变化前后';
  const amount = (v: number) => String(v) + (unit ? ' ' + unit : '');
  const svg = svgElement('svg', { viewBox: '0 0 252 214', role: 'img', 'aria-label': [heading, baseLabel, amount(base), valueLabel, amount(value), '差值', amount(delta)].join('，'), 'font-family': 'system-ui, sans-serif' });
  svg.append(text(heading, 1, 16, muted, 14, 250, 550));
  const row = (y: number, name: string, v: number, color: string, solid: boolean) => {
    const end = scale.map(v);
    svg.append(text(name, 1, y, ink, 15, 115, 500), text(amount(v), 251, y, ink, 16, 130, 600, true));
    svg.append(svgElement('rect', { x: 1, y: y + 13, width: 250, height: 10, rx: 3, fill: rule }));
    if (v !== 0) svg.append(svgElement('rect', { x: Math.min(zero, end), y: y + 13, width: Math.abs(end - zero), height: 10, rx: 2, stroke: color, 'stroke-width': 1.3, fill: color, 'fill-opacity': solid ? 1 : 0.09 }));
    if (low < 0 && high > 0) svg.append(svgElement('line', { x1: zero, x2: zero, y1: y + 9, y2: y + 27, stroke: ink }));
  };
  row(52, baseLabel, base, kind === 'goal' ? goalColor(dark) : palette[focus.reference?.series ?? 0], false);
  row(111, valueLabel, value, palette[focus.series], true);
  svg.append(svgElement('path', { d: 'M1 159H251', stroke: rule, fill: 'none' }));
  const signed = (kind === 'range' ? '' : delta > 0 ? '+' : delta < 0 ? '−' : '') + amount(Math.abs(delta));
  svg.append(text(kind === 'goal' ? '与目标相差' : kind === 'gap' ? '两项之差' : kind === 'range' ? '相差' : '变化量', 1, 195, muted, 14, 88), text(signed, 251, 197, palette[0], 24, 158, 650, true));
  return svg;
}

// 导出重新排版整张图，保留结论、标注、单位和对照图。页面控件不会进入 SVG。
export function insightSvg(figure: Figure, dark: boolean, selection: string[], scope?: string) {
  const { view, focus, insight } = figure;
  const { ink, muted, rule, paper } = inks(dark);
  const chart = view.chart;
  const svg = svgElement('svg', { xmlns: namespace, width: 1110, height: 515, viewBox: '0 0 1110 515', role: 'img', 'font-family': 'system-ui, sans-serif' });
  const title = svgElement('title', {});
  title.textContent = insight.headline;
  const desc = svgElement('desc', {});
  desc.textContent = insight.detail + ' ' + (selection.length ? '已选 ' + selection.join('、') + '。解读基于完整结果表。' : '');
  svg.append(title, desc, svgElement('rect', { width: 1110, height: 515, fill: paper }), text(scope ?? (insight.kind === 'goal' ? '目标对照' : READINGS[insight.kind]), 32, 35, muted, 15, 1040), text(insight.headline, 32, 74, ink, 28, 1040, 650), text(insight.detail, 32, 106, muted, 16, 1040));
  const colors = chartColors(dark, focus);
  let left = 32;
  for (const [i, item] of chart.series.entries()) {
    const label = item.name + (chart.unit ? '（' + chart.unit + '）' : '');
    svg.append(svgElement('circle', { cx: left + 5, cy: 148, r: 5, fill: colors[i] }), text(label, left + 18, 153, ink, 14, 333));
    left += Math.min(333, estimateTextWidth(label, 14)) + 46;
  }
  const rendered = renderAgentChartSVG(chart, selection, dark, { width: 731, height: 313 }, insightChartFocus(figure));
  const plot = new DOMParser().parseFromString(rendered, 'image/svg+xml').documentElement;
  if (plot.localName !== 'svg') throw new Error('主图导出失败。');
  plot.setAttribute('x', '32');
  plot.setAttribute('y', '172');
  const evidence = evidenceFigure(figure, dark);
  evidence.setAttribute('x', '824');
  evidence.setAttribute('y', '211');
  evidence.setAttribute('width', '252');
  evidence.setAttribute('height', '214');
  svg.append(plot, svgElement('path', { d: 'M794 146V472', stroke: rule }), evidence);
  return new XMLSerializer().serializeToString(svg);
}
