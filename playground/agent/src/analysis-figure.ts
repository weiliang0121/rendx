import { distributionFigure } from './analysis-distribution';
import { renderAgentChartSVG } from './chart';
import { compositionColors, compositionHeatmap, compositionRings } from './composition-figure';
import { COMPARISON_HEADERS, comparisonRows, compositionSvg } from './composition-svg';
import { inks, namespace, svgElement, text } from './figure-svg';
import { insightChartFocus, insightSvg } from './insight-figure';
import { relationFigure } from './relation-figure';
import { relationSvg } from './relation-svg';

import type { AnalysisAnswer, AnalysisTable } from './analysis';

export function analysisSvg(answer: AnalysisAnswer, scope: string, dark: boolean) {
  switch (answer.kind) {
    case 'composition':
      return compositionSvg(answer.result, scope, dark);
    case 'relation':
      return relationSvg(answer.result, scope, dark);
    case 'trend':
      return insightSvg(answer.result, dark, [], scope);
    case 'distribution': {
      const { ink, muted, paper } = inks(dark);
      const chart = new DOMParser().parseFromString(distributionFigure(answer.result, 1020, dark), 'image/svg+xml').documentElement;
      const height = Number(chart.getAttribute('height')) + 144;
      const root = svgElement('svg', { xmlns: namespace, width: 1080, height, viewBox: '0 0 1080 ' + height, 'font-family': 'system-ui,sans-serif' });
      chart.setAttribute('x', '30');
      chart.setAttribute('y', '118');
      root.append(svgElement('rect', { width: 1080, height, fill: paper }), text(scope, 30, 30, muted, 14, 1020), text(answer.headline, 30, 66, ink, 23, 1020, 650), text(answer.detail, 30, 96, muted, 14, 1020), chart);
      return root.outerHTML;
    }
  }
}

// 预览只说明整表和选区的关系。主图和每一处解释都使用选区内的记录。
export function rangeStrip(table: AnalysisTable, field: number, start: number, end: number, width: number) {
  const values = table.rows.map((row) => row[field]);
  const low = Math.min(...values),
    span = Math.max(...values) - low;
  const step = width / values.length;
  const svg = svgElement('svg', { width, height: 42, viewBox: '0 0 ' + width + ' 42' });
  const points = values.map((v, i) => [(i + 0.5) * step, span === 0 ? 21 : 32 - (22 * (v - low)) / span].join(',')).join(' ');
  const x = start * step,
    w = (end - start + 1) * step;
  svg.append(svgElement('polyline', { points, fill: 'none', 'stroke-width': 1.5, stroke: 'var(--fg-muted)' }), svgElement('rect', { x: x + 1, y: 1, width: w - 2, height: 40, rx: 5, fill: 'var(--accent)', 'fill-opacity': 0.1, stroke: 'var(--accent)', 'stroke-opacity': 0.44 }));
  for (const edge of [x + 3, x + w - 3]) svg.append(svgElement('rect', { x: edge - 1.5, y: 13, width: 3, height: 16, rx: 1.5, fill: 'var(--accent)' }));
  return svg;
}

export function drawAnalysis(answer: AnalysisAnswer, width: number, dark: boolean) {
  const container = document.createElement('div');
  container.className = 'plot';
  switch (answer.kind) {
    case 'trend': {
      const { view } = answer.result;
      container.innerHTML = renderAgentChartSVG(view.chart, [], dark, { width, height: Math.min(330, Math.max(248, Math.round(width * 0.43))) }, insightChartFocus(answer.result));
      break;
    }
    case 'relation':
      container.innerHTML = relationFigure(answer.result.plot, width, dark);
      break;
    case 'distribution':
      container.innerHTML = distributionFigure(answer.result, width, dark);
      break;
    case 'composition': {
      const { plot } = answer.result;
      const colors = compositionColors(dark);
      const rings = document.createElement('div');
      rings.className = 'rings';
      const ringWidth = width >= 690 ? Math.min(430, Math.floor(width * 0.48)) : Math.min(440, width);
      rings.innerHTML = compositionRings(plot, ringWidth, dark);
      const table = document.createElement('table');
      const head = table.createTHead().insertRow();
      for (const header of COMPARISON_HEADERS) {
        const th = document.createElement('th');
        th.textContent = header;
        head.append(th);
      }
      const body = table.createTBody();
      for (const [i, row] of comparisonRows(answer.result).entries()) {
        const tr = body.insertRow();
        tr.dataset.part = String(i);
        tr.style.setProperty('--tone', colors[i]);
        if (plot.focus === i) tr.dataset.focus = 'true';
        for (const label of row) tr.insertCell().textContent = label;
      }
      const heat = document.createElement('div');
      heat.className = 'heat';
      heat.innerHTML = compositionHeatmap(plot, width, dark);
      const labels = heat.querySelector('[data-gutter]');
      heat.onscroll = () => labels?.setAttribute('transform', 'translate(' + Math.max(0, heat.scrollLeft) + ' 0)');
      const pair = document.createElement('div');
      pair.className = width >= 690 ? 'pair' : 'pair stack';
      pair.append(rings, table);
      container.append(pair, heat);
      break;
    }
  }
  return container;
}
