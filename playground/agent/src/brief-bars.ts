import { estimateTextWidth, linearScale } from '@weiliang0121/rendx-chart-plugin';

import { signed } from './brief';
import { chartColors } from './chart-focus';
import { inks, svgElement, text } from './figure-svg';

import type { ChartColumns } from './chart';
import type { ChartData } from './protocol';

const HEIGHT = 144;

// 与主图共用列中心。相邻差从第二期开始，首期留空，不补一根零值柱。
export function briefBars(data: ChartData, { width, centers }: ChartColumns, dark: boolean, focus: number[], selected: string[]) {
  const { labels, unit } = data;
  const values = data.series[0].values;
  const last = labels.length - 1;
  const step = last ? (centers[last] - centers[0]) / last : 2 * Math.min(centers[0], width - centers[0]);
  const barWidth = Math.min(36, step * 0.54);
  const scale = linearScale({ domain: [Math.min(0, ...values), Math.max(0, ...values)], range: [100, 23] });
  const zero = scale.map(0);
  const { muted, ink } = inks(dark);
  const [positive, negative] = chartColors(dark, { series: 0, reference: { series: 1, index: 0 } });
  const left = Math.max(0, centers[0] - step / 2);
  const right = Math.min(width, centers[last] + step / 2);
  const svg = svgElement('svg', { width, height: HEIGHT, viewBox: '0 0 ' + width + ' ' + HEIGHT, role: 'img', 'aria-label': data.title + (unit ? '（' + unit + '）' : ''), 'font-family': 'system-ui, sans-serif' });
  svg.append(svgElement('line', { x1: left, x2: right, y1: zero, y2: zero, stroke: muted, 'stroke-opacity': 0.55 }));

  const columns = centers.map((x, i) => {
    const v = values[i];
    const color = v > 0 ? positive : v < 0 ? negative : muted;
    const active = focus.includes(i);
    const picked = selected.includes(labels[i]);
    const y = scale.map(v);
    const top = v === 0 ? y - 1.5 : Math.min(y, zero);
    const height = v === 0 ? 3 : Math.abs(y - zero);
    const group = svgElement('g', { 'data-brief-index': i });
    const title = svgElement('title', {});
    title.textContent = labels[i] + '　' + signed(v) + unit;
    const slot = { x: Math.max(0, x - step / 2), y: 0, width: step, height: HEIGHT };
    const bar = svgElement('rect', { x: x - barWidth / 2, y: top, width: barWidth, height, rx: Math.min(3, height / 3), fill: color, 'fill-opacity': active || picked || !focus.length ? 1 : 0.52 });
    group.append(title);
    if (picked) group.append(svgElement('rect', { ...slot, fill: positive, 'fill-opacity': 0.12 }));
    group.append(bar, svgElement('rect', { ...slot, fill: 'transparent' }));
    svg.append(group);
    return { i, x, y, color, active, picked, top, bottom: top + height, value: signed(v) };
  });

  // 先给解读关注的柱和选区留位置。数值过密时优先呈现极值，完整标签和读数保留在每列的 title 中。
  const occupied = columns.map(({ x, top, bottom }) => ({ left: x - barWidth / 2, right: x + barWidth / 2, top, bottom }));
  function label(content: string, x: number, y: number, color: string, bold: boolean) {
    const size = bold ? 13 : 12;
    // 等宽数字和日期可紧排，其他分类为宽字母、汉字和符号留出一整字宽。
    const ratio = /^W?[\d.−+/-]+$/.test(content) ? 0.75 : 1.08;
    const extent = Math.min(width - 12, estimateTextWidth(content, size, ratio) + 4);
    const center = Math.max(extent / 2 + 2, Math.min(x, width - extent / 2 - 2));
    const a = center - extent / 2;
    const b = center + extent / 2;
    if (occupied.some((r) => r.left < b + 3 && r.right > a - 3 && r.top < y + 5 && r.bottom > y - size - 2)) return false;
    const node = text(content, center, y, color, size, extent, bold ? 650 : 450);
    node.setAttribute('text-anchor', 'middle');
    node.setAttribute('pointer-events', 'none');
    svg.append(node);
    occupied.push({ left: a, right: b, top: y - size, bottom: y + 4 });
    return true;
  }

  const extrema = [values.indexOf(Math.min(...values)), values.indexOf(Math.max(...values))];
  const priority = (c: (typeof columns)[number]) => (c.active ? 0 : c.picked ? 1 : extrema.includes(c.i) ? 2 : 3);
  const dates = labels.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v.slice(0, 4) === labels[0].slice(0, 4));
  for (const c of columns.sort((a, b) => priority(a) - priority(b))) {
    const { i, x, y, color, active, picked } = c;
    const emphasized = active || picked;
    const name = dates && step < 92 ? labels[i].slice(5) : labels[i];
    const chars = Array.from(name);
    const tick = chars.length > 10 ? chars.slice(0, 5).join('') + '…' + chars.slice(-3).join('') : name;
    label(tick, x, 138, emphasized ? ink : muted, false);
    if (priority(c) === 3 && step < estimateTextWidth(c.value, 12, 0.75) + 7) continue;
    const sign = values[i] < 0 ? 1 : -1;
    if (label(c.value, x, y + (sign > 0 ? 16 : -8), emphasized ? color : muted, emphasized)) continue;
    // 密集列的读数若会盖住相邻柱，尝试移到上、下边缘，引线仍指向真实端点。
    if (label(c.value, x, sign > 0 ? 116 : 15, color, emphasized)) {
      svg.append(svgElement('line', { x1: x, x2: x, y1: y + sign * 2, y2: sign > 0 ? 102 : 21, stroke: color, 'stroke-opacity': 0.65, 'pointer-events': 'none' }));
    }
  }
  if (left >= 20) label('0', left - 13, zero + 4, muted, false);
  return svg;
}
