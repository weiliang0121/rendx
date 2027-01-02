import { compareColumns, movementCounts } from './comparison-data.ts';
import { columnCenter } from './chart-focus.ts';

import type { ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { ChartFocus } from './chart-focus.ts';
import type { ChartData } from './protocol.ts';

export function comparisonDescription(data: ChartData, focus?: ChartFocus) {
  const kind = focus?.comparison;
  if (!kind) return '';
  const groups = compareColumns(data, kind);
  if (kind === 'change') return ' · ' + movementCounts(groups).join('，');
  const [a, b] = data.series;
  return ' · ' + a.name + '高于' + b.name + ' ' + groups.up.length + ' 项' + (groups.up.length ? '，' + groups.up.map((i) => data.labels[i]).join('、') : '');
}

// 使用与主图相同的列中心。符号放在轴与标签之间，不改变坐标、原始折线和鼠标命中范围。
export function comparisonAnnotation(session: ChartSession, data: ChartData, dark: boolean, focus?: ChartFocus) {
  const kind = focus?.comparison;
  if (!kind) return '';
  const { up, down, equal } = compareColumns(data, kind);
  const { y = 0, height } = session.current.spec.plot;
  const step = session.chart.scales.x.step!();
  const baseline = y + height;
  const positive = dark ? '#58e0c8' : '#007e6e';
  const negative = dark ? '#ffc36e' : '#a75007';
  const neutral = dark ? '#adadad' : '#676b72';
  const half = Math.min(4, step * 0.33);
  function mark(i: number, direction: 'up' | 'down' | 'equal') {
    const x = columnCenter(session, i);
    const cy = baseline + 4;
    const color = direction === 'up' ? positive : direction === 'down' ? negative : neutral;
    const dy = direction === 'up' ? -2 : 2;
    const path = direction === 'equal' || half < 2 ? 'M' + (x - half) + ' ' + cy + 'h' + 2 * half : 'M' + (x - half) + ' ' + (cy - dy) + 'L' + x + ' ' + (cy + dy) + 'L' + (x + half) + ' ' + (cy - dy);
    return `<path data-chart-step="${i}" data-direction="${direction}" d="${path}" fill="none" stroke="${color}" stroke-linejoin="round" stroke-width="1.8"/>`;
  }
  if (kind === 'change') return up.map((i) => mark(i, 'up')).join('') + down.map((i) => mark(i, 'down')).join('') + equal.map((i) => mark(i, 'equal')).join('');
  const w = step * 0.84;
  return up
    .map((i) => {
      const x = columnCenter(session, i);
      return `<g data-chart-higher="${i}"><rect x="${x - w / 2}" y="${y}" width="${w}" height="${height}" rx="3" fill="${positive}" opacity=".10"/><path d="M${x - w / 2} ${baseline + 3}h${w}" fill="none" stroke="${positive}" stroke-width="3"/></g>`;
    })
    .join('');
}
