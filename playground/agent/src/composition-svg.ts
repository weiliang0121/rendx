import { percentValue, quantity, rawDifference } from './composition';
import { compositionColors, compositionHeatmap, compositionRings } from './composition-figure';
import { inks, namespace, svgElement, text } from './figure-svg';

import type { CompositionAnswer } from './composition';

export function comparisonRows({ plot, parts }: CompositionAnswer) {
  const { fields, frames, from, to } = plot;
  return fields.map((name, i) => {
    const points = parts[i]?.points;
    const before = frames[from].values[i],
      after = frames[to].values[i];
    const delta = parts[i]?.delta ?? (before === null || after === null ? null : rawDifference(before, after));
    const raw = delta === null ? '—' : (delta > 0 ? '+' : delta < 0 ? '−' : '') + Math.abs(delta);
    const change = points === undefined ? '—' : points === 0 ? '持平' : (points > 0 ? '+' : '−') + percentValue(Math.abs(points));
    const values = [frames[from], frames[to]].map((f) => quantity(f.values[i]));
    return [name, ...values, raw, change];
  });
}
export const COMPARISON_HEADERS = ['分项', '参照值', '本期值', '原值差', '占比差（百分点）'];

function embed(source: string, x: number, y: number) {
  const element = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
  element.setAttribute('x', String(x));
  element.setAttribute('y', String(y));
  return element;
}

export function compositionSvg(answer: CompositionAnswer, scope: string, dark: boolean) {
  const { ink, muted, paper, rule } = inks(dark);
  const { plot } = answer;
  const colors = compositionColors(dark);
  const rows = comparisonRows(answer);
  const block = Math.max(290, rows.length * 36 + 48);
  const rings = embed(compositionRings(plot, 476, dark), 26, 0);
  rings.setAttribute('y', String(109 + (block - Number(rings.getAttribute('height'))) / 2));
  const heat = embed(compositionHeatmap(plot, 1056, dark), 32, 171 + block);
  const width = Number(heat.getAttribute('width')) + 64;
  const height = Number(heat.getAttribute('height')) + block + 194;
  const svg = svgElement('svg', { xmlns: namespace, width, height, viewBox: '0 0 ' + width + ' ' + height, 'font-family': 'system-ui,sans-serif' });
  svg.append(svgElement('rect', { width, height, fill: paper }), text(scope, 32, 33, muted, 14, width - 64), text(answer.headline, 32, 67, ink, 24, width - 64, 640), text(answer.detail, 32, 94, muted, 15, width - 64), rings);
  const left = 512;
  const step = (width - 32 - left) / COMPARISON_HEADERS.length;
  const top = 109 + (block - rows.length * 36) / 2;
  [COMPARISON_HEADERS, ...rows].forEach((row, i) => {
    const y = top + i * 36;
    const selected = i === plot.focus + 1;
    if (selected) svg.append(svgElement('rect', { x: left - 6, y: y - 22, rx: 6, width: step * COMPARISON_HEADERS.length + 12, height: 34, fill: colors[i - 1], opacity: 0.09 }));
    if (i) svg.append(svgElement('circle', { cx: left + 10, cy: y - 5, r: 5, fill: colors[i - 1] }));
    row.forEach((label, j) => svg.append(text(label, j ? left + (j + 1) * step - 6 : left + 24, y, i ? ink : muted, i ? 15 : 13, step - (j ? 12 : 24), selected ? 650 : 450, !!j)));
  });
  svg.append(svgElement('line', { x1: 32, y1: block + 120, x2: width - 32, y2: block + 120, stroke: rule }), text('各期占比', 32, block + 151, ink, 16, 142, 600), heat);
  if (plot.hits?.length) svg.append(text('周峰值　' + plot.hits.map((i) => plot.frames[i].label).join('   ·   '), width - 32, block + 151, muted, 13, width - 220, 500, true));
  return svg.outerHTML;
}
