import {Node} from 'rendx-engine';

import {pointSegments} from './base';

import type {SeriesMarkDefinition} from '../types';
import type {CurveShape} from 'rendx-engine';

export interface LineMarkOptions {
  /** 曲线插值方式，透传给 `rendx-shape` 的 segmentLine（linear / cardinal / …） */
  readonly curve?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly fill?: string;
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
  const {curve = 'linear', stroke = '#5b8ff9', strokeWidth = 2, fill = 'none'} = options;

  return {
    type: 'line',
    series: true,
    traits: {pickable: false},
    create() {
      return Node.create('curve', {stroke, strokeWidth, fill});
    },
    update(node, rows, ctx) {
      const shape = node.shape as CurveShape;
      const segments = pointSegments(rows, ctx, 'y');
      if (segments.length === 0) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      shape.options(curve, false);
      shape.from(segments);
      node.setDirty(true);
    },
  };
}

/** 默认折线 mark */
export const lineMark: SeriesMarkDefinition = createLineMark();
