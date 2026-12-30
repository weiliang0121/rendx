import { Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR } from '../palette/series';

import { pointSegments, sampleByPixel } from './base';

import type { SeriesMarkDefinition } from '../types';
import type { CurveShape } from '@weiliang0121/rendx-engine';

export interface LineMarkOptions {
  /** 曲线插值方式，透传给 `rendx-shape` 的 segmentLine（linear / cardinal / …） */
  readonly curve?: string;
  /** 直角坐标的非闭合线性折线按像素列保留首尾和极值。默认不采样。 */
  readonly sampling?: 'minmax';
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly fill?: string;
  /**
   * 首尾相连，默认 `false`。
   *
   * 雷达图就是「极坐标里的一圈闭合折线」：直角坐标下闭合一个普通折线没意义，
   * 但在极坐标里把最后一个点连回第一个点，画的才是一个多边形而不是一条开口曲线。
   * 少于三个点的段落不闭（两个点加一条回边只是在同一条线上描一遍）。
   */
  readonly closed?: boolean;
}

/**
 * 折线 mark。
 *
 * 一个系列一个节点：一条线的身份是“这条线”，不是线上的点，所以逐行建节点在这里没有意义。
 * 缺值处断开成多段（`pointSegments` 负责），不把两个相隔很远的点连成一条假线段。
 *
 * 默认不参与命中：细线的包围盒铺满整个 plot，让它可点会让空白处也能选中它。
 */
export function createLineMark<T = Record<string, unknown>>(options: LineMarkOptions = {}): SeriesMarkDefinition<T> {
  const { curve = 'linear', stroke = DEFAULT_MARK_COLOR, strokeWidth = 2, fill = 'none', closed = false } = options;
  const sample = options.sampling === 'minmax' && curve === 'linear' && !closed;

  return {
    type: 'line',
    series: true,
    traits: { pickable: false },
    create() {
      return Node.create('curve', { stroke, strokeWidth, fill });
    },
    update(node, rows, ctx) {
      const shape = node.shape as CurveShape;
      const segments = pointSegments(rows, ctx, 'y');
      if (segments.length === 0) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      if (sample && ctx.coord.kind !== 'polar') sampleByPixel(segments);
      // 闭合交给 shape：它对每一段自己补 Z，不需要在这里把首点再 push 一遍
      shape.options(curve, closed && segments.every((segment) => segment.length > 2));
      shape.from(segments);
    },
  };
}

/** 默认折线 mark */
export const lineMark: SeriesMarkDefinition = /* @__PURE__ */ createLineMark();
