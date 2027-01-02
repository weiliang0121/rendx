import { inks, svgElement, text, namespace } from './figure-svg';
import { coefficient, inspectRelation } from './relation';
import { relationColors, relationFigure } from './relation-figure';
import type { RelationAnswer } from './relation';

export function relationSvg(answer: RelationAnswer, scope: string, dark: boolean, inspected?: number) {
  const { ink, muted, paper, rule } = inks(dark);
  const { plot, stats } = answer;
  const id = inspected ?? plot.focus?.id;
  const check = id === undefined ? undefined : inspectRelation(answer, id);
  const source = relationFigure({ ...plot, focus: check?.focus ?? plot.focus }, 1040, dark);
  const chart = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
  chart.setAttribute('x', '20');
  chart.setAttribute('y', '112');
  for (const hit of chart.querySelectorAll('[data-row]')) hit.remove();
  const legends = [{ name: '整体', stats: stats.overall }, ...stats.groups];
  const bottom = 112 + Number(chart.getAttribute('height')) + 16;
  const height = bottom + Math.ceil(legends.length / 3) * 32 + (check ? 32 : 0) + 49;
  const svg = svgElement('svg', { xmlns: namespace, width: 1080, height, viewBox: '0 0 1080 ' + height, 'font-family': 'system-ui,sans-serif' });
  svg.append(svgElement('rect', { width: 1080, height, fill: paper }), text(scope, 30, 29, muted, 14, 1020), text(answer.headline, 30, 61, ink, 22, 1018, 640), text(answer.detail, 30, 88, muted, 14, 1018), chart, svgElement('line', { x1: 30, x2: 1050, y1: bottom, y2: bottom, stroke: rule }));
  const colors = relationColors(dark);
  legends.forEach(({ name, stats }, i) => {
    const x = 30 + (i % 3) * 342,
      y = bottom + 27 + Math.floor(i / 3) * 32;
    svg.append(svgElement('line', { stroke: i ? colors[i - 1] : muted, x1: x, x2: x + 24, y1: y - 5, y2: y - 5, 'stroke-width': 2, 'stroke-dasharray': i ? 'none' : '5 4' }), text(name + '   ·   ' + stats.n + ' 条   ' + (stats.r === null ? (stats.n < 3 ? '不足 3 条' : '数值恒定') : coefficient(stats.r)), x + 34, y, ink, 14, 287, 520));
  });
  if (check) svg.append(text('核对 ' + check.point.label + '　' + check.caption, 30, height - 49, ink, 14, 1020));
  svg.append(text('r 为 Pearson 相关系数。拟合线只覆盖各自的观测范围。相关不代表因果。', 30, height - 18, muted, 13, 1020));
  return svg.outerHTML;
}
