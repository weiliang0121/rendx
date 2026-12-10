import { bandScale } from './band';

import type { Key, Scale } from '../types';

export interface PointScaleOptions {
  domain: readonly Key[];
  range: readonly [number, number];
  /** 两端留白，相对一个 step；0 表示首尾贴边 */
  padding?: number;
  align?: number;
  round?: boolean;
}

/**
 * 点标度：类别各自落在一个点上，没有带宽。
 *
 * 就是 `bandScale` 把 `paddingInner` 拉到 1（带宽变为 0）的特例，
 * 折线图的 x 轴、散点图的类别轴用它，`map` 天然返回点位。
 */
export function pointScale({ domain, range, padding = 0, align = 0.5, round = false }: PointScaleOptions): Scale {
  return bandScale({ domain, range, paddingInner: 1, paddingOuter: padding, align, round });
}
