import {Node} from 'rendx-engine';

import {project, toScreen} from './base';

import type {MarkDefinition} from '../types';
import type {CircleShape} from 'rendx-engine';

export interface PointMarkOptions {
  /** 半径，像素。默认 3 */
  readonly r?: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly lineWidth?: number;
}

/**
 * 散点 mark。
 *
 * 半径是给定的像素值，不随带宽缩放：点的大小是“眼睛的判断”，与类别有几档无关；
 * 想表达数值大小请换编码（面积编码属于后续阶段的 symbol / 尺寸通道）。
 */
export function createPointMark<T = Record<string, unknown>>(options: PointMarkOptions = {}): MarkDefinition<T> {
  const {r = 3, fill = '#5b8ff9', stroke = 'none', lineWidth} = options;

  return {
    type: 'point',
    create() {
      return Node.create('circle', {fill, stroke, lineWidth});
    },
    update(node, row, ctx) {
      const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
      if (!point) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      (node.shape as CircleShape).from(point[0], point[1], r);
      node.setDirty(true);
    },
  };
}

/** 默认散点 mark */
export const pointMark: MarkDefinition = createPointMark();
