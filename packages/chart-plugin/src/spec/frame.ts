import { axisSize } from '../guide';

import type { Size } from '@weiliang0121/rendx-core';
import type { ChartSpec } from './types';

function dimension(value: number, path: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${path} must be positive and finite`);
  return value;
}

/** 只在缺省位置时为轴留白。显式 plot 坐标、轴带和画布尺寸由调用方控制。 */
export function chartFrame<T>(spec: ChartSpec<T>, options: Partial<Size> = {}) {
  const margin = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const guide of spec.guides ?? []) {
    if (guide.type !== 'axis') continue;
    const y = guide.axis === 'y';
    const side = y ? (guide.side === 'right' ? 'right' : 'left') : guide.side === 'top' ? 'top' : 'bottom';
    margin[side] = Math.max(margin[side], (guide.offset ?? 0) + (guide.size ?? (y ? 48 : axisSize(guide))));
    if (y) {
      margin.top = Math.max(margin.top, 10);
      margin.bottom = Math.max(margin.bottom, 10);
    } else {
      margin.left = Math.max(margin.left, 20);
      margin.right = Math.max(margin.right, 20);
    }
  }
  const { x = margin.left, y = margin.top, width, height } = spec.plot;
  return {
    plot: { x, y, width, height },
    size: {
      width: dimension(options.width ?? Math.ceil(x + width + Math.max(spec.plot.x ?? 0, margin.right)), 'width'),
      height: dimension(options.height ?? Math.ceil(y + height + Math.max(spec.plot.y ?? 0, margin.bottom)), 'height'),
    },
  };
}
