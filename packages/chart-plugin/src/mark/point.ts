import { Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR } from '../palette/series';

import { project, toScreen } from './base';

import type { MarkContext, MarkDefinition } from '../types';
import type { CircleShape } from '@weiliang0121/rendx-engine';

export interface PointMarkOptions {
  /** 半径，像素。默认 3 */
  readonly r?: number;
  /**
   * 用哪个通道表达尺寸，默认 `'size'`。
   *
   * 通道自己带标度时才有意义，标度的 `range` 就是半径像素——**范围由调用方给定**，
   * 这里不去看别的点有多大再算：量尺寸正是这套东西拒绝做的事。
   */
  readonly sizeChannel?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

/**
 * 散点 mark。
 *
 * 半径默认是给定的像素值，不随带宽缩放：点的大小是“眼睛的判断”，与类别有几档无关。
 * 要表达数值大小就把它放进尺寸通道：`size` 挂一个有 `range` 的标度即可。
 * 面积正比于数值请用 `sqrtScale`（range 给的是半径，线性映射会让面积按平方放大）。
 */
export function createPointMark<T = Record<string, unknown>>(options: PointMarkOptions = {}): MarkDefinition<T> {
  const { r = 3, sizeChannel = 'size', fill = DEFAULT_MARK_COLOR, stroke = 'none', strokeWidth } = options;

  return {
    type: 'point',
    create() {
      return Node.create('circle', { fill, stroke, strokeWidth });
    },
    update(node, row, ctx) {
      const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
      if (!point) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      (node.shape as CircleShape).from(point[0], point[1], radiusOf(row.values, ctx, sizeChannel, r));
    },
  };
}

/**
 * 尺寸编码：通道值经标度映射成像素半径。
 *
 * 没有标度、值不是有限数、或标度算出 NaN 时退回恒定半径——**不隐藏这个点**：
 * 隐藏会让“少了一个点”和“值为空”分不清，而半径是次要编码，退回默认值仍读得出 x / y。
 */
function radiusOf(values: Readonly<Record<string, unknown>>, ctx: MarkContext, channel: string, fallback: number): number {
  const scale = ctx.scales[channel];
  if (!scale) return fallback;
  const raw = values[channel];
  // 只认有限数值：`Number(null)` 是 0，照那样算会把“缺值”画成最小的一颗点
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : Number.NaN;
  if (Number.isNaN(value)) return fallback;
  const mapped = Number(scale.map(value));
  return Number.isFinite(mapped) ? Math.max(0, mapped) : fallback;
}

/** 默认散点 mark */
export const pointMark: MarkDefinition = createPointMark();
