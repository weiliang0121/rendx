import { estimateTextWidth } from '@weiliang0121/rendx-chart-plugin';

import { briefSelection, signed } from './brief';
import { briefBars } from './brief-bars';
import { chartColors } from './chart';
import { appendLegend, figurePlot } from './density-export';
import { inks, namespace, svgElement, text } from './figure-svg';

import type { Brief } from './brief';
import type { ChartColumns } from './chart';
import type { DensityScene } from './density';

export function companionSvg(brief: Brief, layout: ChartColumns, dark: boolean, selection: string[]) {
  const { companion, offset, highlights } = brief;
  return briefBars(companion, { width: layout.width, centers: layout.centers.slice(offset) }, dark, highlights, selection);
}

export function briefFooter(brief: Brief, selection: string[]) {
  return briefSelection(brief, selection) || (brief.offset ? '首期没有上期可比，增减从第二期算起。' : '差额按图例顺序计算，正数表示第一项更高。');
}

// 重新排版两张图，共用一组实际列中心。只导出解读与读数，不复制控件和交互事件。
export function briefSvg(brief: Brief, scope: string, dark: boolean, selection: string[], scene?: DensityScene) {
  const { primary, companion, metrics, note } = brief;
  const { view, insight } = primary;
  const focus = scene ? scene.focus : primary.focus;
  const { chart } = view;
  const { ink, muted, rule, paper } = inks(dark);
  const width = 1110;
  const plotWidth = width - 64;
  const { plot, columns, bottom } = figurePlot(chart, selection, dark, { width: plotWidth, height: 260 }, 164, focus, scene?.drawing);
  const height = bottom + 266;
  const svg = svgElement('svg', { xmlns: namespace, width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'font-family': 'system-ui, sans-serif' });
  const title = svgElement('title', {});
  title.textContent = insight.headline;
  const desc = svgElement('desc', {});
  desc.textContent = brief.detail + ' ' + companion.title + '。' + note + ' ' + briefFooter(brief, selection);
  const palette = chartColors(dark, focus);
  const ruleAt = (y: number) => svgElement('path', { d: 'M32 ' + y + 'h' + plotWidth, stroke: rule, fill: 'none' });
  svg.append(title, desc, svgElement('rect', { width, height, fill: paper }), text(scope, 32, 34, palette[0], 14, plotWidth, 560), text(insight.headline, 32, 75, ink, 26, 549, 650), text(brief.detail, 32, 106, muted, 15, 549));
  metrics.forEach(({ label, value, signed: withSign, unit }, i) => {
    const left = 601 + i * 160;
    svg.append(svgElement('path', { d: 'M' + left + ' 52v56', stroke: rule }), text(label, left + 16, 65, muted, 13, 133), text((withSign ? signed(value) : value) + ' ' + unit, left + 16, 101, ink, 23, 138, 600));
  });
  appendLegend(svg, chart, palette, ink, 153);
  const bars = companionSvg(brief, columns, dark, selection);
  bars.setAttribute('x', '32');
  bars.setAttribute('y', String(bottom + 59));
  const heading = companion.title + (chart.unit ? '（' + chart.unit + '）' : '');
  const headingWidth = Math.min(455, estimateTextWidth(heading, 16, 0.7));
  svg.append(plot, ruleAt(bottom + 14), text(heading, 32, bottom + 45, ink, 16, headingWidth, 600), text(note, 56 + headingWidth, bottom + 45, muted, 15, plotWidth - headingWidth - 24), bars, ruleAt(bottom + 219), text(briefFooter(brief, selection), 32, bottom + 247, muted, 14, plotWidth));
  return new XMLSerializer().serializeToString(svg);
}
