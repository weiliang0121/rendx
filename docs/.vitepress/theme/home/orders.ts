import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const CURRENT = [312, 444, 398, 581, 542, 684, 472, 533, 787, 716, 1084, 834, 793, 962];
const PREVIOUS = [285, 350, 422, 395, 510, 572, 436, 381, 580, 509, 792, 629, 661, 724];
const SCALE = { type: 'linear', domain: [0, 1200] } as const;
const TICKS = [0, 300, 600, 900, 1200];
const LINE = { type: 'line', options: { curve: 'monotone-x', strokeWidth: 2.8 } } as const;
const PEAK = Math.max(...CURRENT);
export const PEAK_INDEX = CURRENT.indexOf(PEAK);

function total(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0);
}

export function orderSummary(variant: 0 | 1): string {
  const count = total(CURRENT);
  const previous = total(PREVIOUS);
  if (variant) return `近 14 天共 ${count.toLocaleString('zh-CN')} 单，较前 14 天多 ${(count - previous).toLocaleString('zh-CN')} 单，增长 ${((count / previous - 1) * 100).toFixed(1)}%。`;
  return `近 14 天日均 ${Math.round(count / CURRENT.length)} 单，6 月 ${PEAK_INDEX + 15} 日达到峰值 ${PEAK.toLocaleString('zh-CN')} 单。`;
}

export function orderRequest(variant: 0 | 1, compact = false): ChartRequest {
  const legend = compact ? { x: 6, itemWidth: 62, swatchWidth: 10, swatchGap: 3, fontSize: 11 } : { x: 12, itemWidth: 85, swatchWidth: 17, fontSize: 12 };
  return {
    accessibility: { label: '每日订单量', description: orderSummary(variant), keyboard: true },
    data: CURRENT.map((orders, i) => ({ day: `6/${i + 15}`, orders, ...(variant && { previous: PREVIOUS[i] }) })),
    key: 'day',
    channels: { x: { field: 'day', scale: 'point' }, y: { field: 'orders', scale: SCALE } },
    theme: { palette: ['#246fed', '#118774'], fontFamily: 'system-ui, sans-serif' },
    children: [{ ...LINE, id: '近 14 天' }, ...(variant ? [{ ...LINE, id: '前 14 天', channels: { y: { field: 'previous', scale: SCALE } } }] : [])],
    guides: [
      { type: 'legend', ...legend, y: 3, columns: 2, items: (variant ? ['近 14 天', '前 14 天'] : ['近 14 天']).map((label) => ({ label, shape: 'line' })) },
      { type: 'grid', axis: 'y', tick: { values: TICKS } },
      { type: 'axis', axis: 'y', tickLength: 0, line: { hidden: true }, label: { offset: 10, fontSize: 12 }, tick: { values: TICKS, format: { type: 'number', thousands: true } } },
      { type: 'axis', axis: 'x', tickLength: 0, line: { hidden: true }, label: { offset: 10, fontSize: 12 }, tick: { minGap: 33, values: ['6/16', '6/19', '6/22', '6/25', '6/28'] } },
    ],
    tooltip: { width: 118, lineHeight: 20, fontSize: 12, crosshair: {} },
  };
}
