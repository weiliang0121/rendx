import {Node} from 'rendx-engine';

import type {RectShape} from 'rendx-engine';
import type {MarkDefinition} from './types';

/**
 * 基础柱形 mark。
 *
 * x 走类别标度（取类别中心），y 走数值标度，柱底固定在 y=0 的 baseline。
 * 这里只做几何：数据从哪来、什么时候该重算，都由 chart 决定。
 */
export const barMark: MarkDefinition = {
  type: 'bar',
  create() {
    return Node.create('rect', {fill: '#5b8ff9', stroke: 'none'});
  },
  update(node, row, ctx) {
    const {coord, scales} = ctx;
    const xScale = scales.x;
    const yScale = scales.y;
    if (!xScale || !yScale) return;

    const width = xScale.bandwidth?.() ?? 0;
    // 通道值已经在 chart 里解析好（values），mark 不再自己读字段：换字段名只需改编码
    const centerX = xScale.map(row.values.x);
    const topY = yScale.map(row.values.y);
    const baseY = yScale.map(0);

    // 先算出 plot 内的坐标，再交给 coord 平移到 plot 矩形
    const [left, top] = coord.map(centerX - width / 2, Math.min(topY, baseY));
    const height = Math.abs(baseY - topY);

    (node.shape as RectShape).from(left, top, width, height);
    // 几何变了要自己标脏：layer 的渲染队列按 dirty 重建
    node.setDirty(true);
  },
};
