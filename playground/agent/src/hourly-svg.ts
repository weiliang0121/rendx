import { inks, svgElement, text } from './figure-svg';
import { hourlyFigure } from './hourly-figure';
import { patternFigure } from './pattern-figure';

import type { HourBox } from './hourly-data';
import type { HourlyTurn } from './hourly-review';

function embed(content: string, top: number) {
  const figure = new DOMParser().parseFromString(content, 'image/svg+xml').documentElement;
  figure.setAttribute('x', '20');
  figure.setAttribute('y', String(top));
  for (const hit of figure.querySelectorAll('[data-hour]')) hit.remove();
  return figure;
}

export function hourlySvg(boxes: HourBox[], turn: HourlyTurn, scope: string, dark: boolean) {
  const { ink, muted, paper } = inks(dark);
  const { answer } = turn;
  const trace = answer.pattern?.traces[turn.trace];
  const extra = trace ? 360 : 0;
  const height = 530 + extra;
  const svg = svgElement('svg', { xmlns: 'http://www.w3.org/2000/svg', width: 1140, height, viewBox: '0 0 1140 ' + height, 'font-family': 'system-ui, sans-serif' });
  svg.append(svgElement('rect', { width: 1140, height, fill: paper }), text('冷库温度 · 小时箱线图　' + scope, 32, 29, muted, 14, 1080), text(answer.headline, 32, 61, ink, 21, 1080, 650), text(answer.detail, 32, 87, muted, 14, 1080));
  if (trace) {
    const caption = '测温明细　' + trace.title + '　（' + (turn.trace + 1) + ' / ' + answer.pattern!.traces.length + '）';
    const dates = [...new Set(answer.pattern!.traces.map((t) => t.span.cycle.slice(5)))];
    svg.append(text(caption, 32, 124, ink, 16, 1080, 600), embed(patternFigure(trace.plot, answer.plan.mark!, 1100, dark), 136), text(trace.note, 32, 410, ink, 14, 1080), text('符合条件的日期　' + dates.sort().join('、'), 32, 434, muted, 13, 1080), svgElement('path', { d: 'M32 448H1108', stroke: inks(dark).rule }));
  }
  svg.append(embed(hourlyFigure(boxes, answer.plan, 1100, dark, trace), 106 + extra), text('箱线图横轴为小时，纵轴为温度。箱内横线为中位数，箱体覆盖中间 50% 的读数，圆点为离群点。箱线图标注保留两位小数。', 32, 511 + extra, muted, 14, 1080));
  return svg.outerHTML;
}
