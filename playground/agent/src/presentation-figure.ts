import { presentationFocus } from './presentation';
import { signed } from './brief';
import { briefSvg } from './brief-figure';
import { chartColors } from './chart';
import { appendLegend, figurePlot } from './density-export';
import { inks, namespace, svgElement, text } from './figure-svg';

import type { DensityScene } from './density';
import type { Presentation } from './presentation';

// 保留当前回答的详略。读数不挂载图表，导出宽度只用于排版，不重新选择标注或局部范围。
export function presentationSvg(result: Presentation, scope: string, dark: boolean, selection: string[], scene?: DensityScene): string {
  if (result.format === 'pair') return briefSvg(result.brief, scope, dark, selection, scene);

  const { headline, detail } = result;
  const { ink, muted, paper, rule } = inks(dark);
  const width = result.format === 'number' ? 610 : 1110;
  let height = 228;
  const inner = width - 64;
  const svg = svgElement('svg', { xmlns: namespace, width, role: 'img', 'font-family': 'system-ui, sans-serif' });
  const title = svgElement('title', {});
  const desc = svgElement('desc', {});
  const background = svgElement('rect', { width, fill: paper });
  svg.append(title, desc, background, text(scope, 32, 35, muted, 14, inner, 550));

  if (result.format === 'number') {
    const { value, unit, signed: withSign } = result.amount;
    const number = withSign ? signed(value) : String(value);
    const readout = text(number + (unit ? ' ' + unit : ''), 32, 152, ink, 56, inner, 650);
    if (unit) {
      const suffix = svgElement('tspan', { 'font-size': 24, 'font-weight': 500, fill: muted });
      suffix.textContent = ' ' + unit;
      readout.replaceChildren(number, suffix);
    }
    title.textContent = headline + ' ' + readout.textContent;
    desc.textContent = detail;
    svg.append(text(headline, 32, 75, ink, 21, inner, 560), readout, text(detail, 32, 195, muted, 17, inner));
  } else {
    const { chart } = result;
    const top = detail ? 166 : 134;
    const focus = scene ? scene.focus : presentationFocus(result);
    const main = figurePlot(chart, selection, dark, { width: inner, height: 320 }, top, focus, scene?.drawing);
    const description = [detail, main.plot.querySelector('desc')?.textContent];
    title.textContent = headline;
    svg.append(text(headline, 32, 75, ink, 27, inner, 650));
    if (detail) svg.append(text(detail, 32, 107, muted, 16, inner));
    appendLegend(svg, chart, chartColors(dark, focus), ink, top - 14);
    svg.append(main.plot);
    height = main.bottom + 24;
    const zoom = scene?.zoom;
    if (zoom) {
      const local = figurePlot(zoom.chart, selection, dark, { width: inner, height: 220 }, main.bottom + 59, zoom.focus, zoom.drawing);
      svg.append(svgElement('path', { d: 'M32 ' + (main.bottom + 14) + 'h' + inner, stroke: rule }), text(zoom.title, 32, main.bottom + 45, ink, 16, inner, 600), local.plot);
      description.push(zoom.title, local.plot.querySelector('desc')?.textContent);
      height = local.bottom + 24;
    }
    desc.textContent = description.filter(Boolean).join(' ');
  }
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  background.setAttribute('height', String(height));
  return new XMLSerializer().serializeToString(svg);
}
