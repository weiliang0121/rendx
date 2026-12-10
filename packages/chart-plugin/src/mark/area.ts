import { Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR } from '../palette/series';

import { areaSegments } from './base';

import type { SeriesMarkDefinition } from '../types';
import type { AreaShape } from '@weiliang0121/rendx-engine';

export interface AreaMarkOptions {
  readonly curve?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  /** 下边界取哪个通道的基线，默认 `'y'` */
  readonly baselineChannel?: string;
}

/**
 * 面积 mark。
 *
 * 与折线同属系列 mark，区别是它有上下两条边界：上边界是数值，下边界是基线。
 * 两侧在缺值处必须一起断开，否则多边形会从缺值处折回去，多出一块三角形。
 */
export function createAreaMark<T = Record<string, unknown>>(options: AreaMarkOptions = {}): SeriesMarkDefinition<T> {
  const { curve = 'linear', fill = DEFAULT_MARK_COLOR, stroke = 'none', strokeWidth, baselineChannel = 'y' } = options;

  return {
    type: 'area',
    series: true,
    traits: { pickable: false },
    create() {
      return Node.create('area', { fill, stroke, strokeWidth });
    },
    update(node, rows, ctx) {
      const shape = node.shape as AreaShape;
      const { upper, lower } = areaSegments(rows, ctx, 'y', baselineChannel);
      if (upper.length === 0) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      shape.options(curve);
      shape.from(upper, lower);
    },
  };
}

/** 默认面积 mark */
export const areaMark: SeriesMarkDefinition = createAreaMark();
