import { estimateTextWidth } from '@weiliang0121/rendx-chart-plugin';

import { renderAgentChartSVG } from './chart';
import { svgElement, text } from './figure-svg';

import type { ChartColumns, ChartDrawing, ChartFocus } from './chart';
import type { ChartData } from './protocol';

export function figurePlot(chart: ChartData, selection: string[], dark: boolean, size: { width: number; height: number }, y: number, focus?: ChartFocus, drawing?: ChartDrawing) {
  let columns!: ChartColumns;
  const rendered = renderAgentChartSVG(
    chart,
    selection,
    dark,
    size,
    focus,
    (layout) => {
      columns = layout;
    },
    drawing,
  );
  const plot = new DOMParser().parseFromString(rendered, 'image/svg+xml').documentElement;
  if (plot.localName !== 'svg') throw new Error('图表导出失败。');
  plot.setAttribute('x', '32');
  plot.setAttribute('y', String(y));
  // 外置标签已经包含在负起点的 viewBox 中，后续内容按实际导出高度顺延。
  return { plot, columns, bottom: y + Number(plot.getAttribute('height')) };
}

export function appendLegend(svg: SVGSVGElement, chart: ChartData, palette: string[], ink: string, y: number) {
  let x = 32;
  chart.series.forEach(({ name }, i) => {
    const label = name + (chart.unit ? '（' + chart.unit + '）' : '');
    svg.append(svgElement('circle', { cx: x + 5, cy: y - 5, r: 5, fill: palette[i] }), text(label, x + 18, y, ink, 14, 460, 500));
    x += Math.min(460, estimateTextWidth(label, 14)) + 48;
  });
}
