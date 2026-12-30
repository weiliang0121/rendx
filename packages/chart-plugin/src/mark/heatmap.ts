import { Node } from '@weiliang0121/rendx-engine';

import { defaultSeries } from '../palette/series';

import { project, toScreen } from './base';

import type { MarkDefinition } from '../types';
import type { RectShape } from '@weiliang0121/rendx-engine';

export interface HeatmapMarkOptions {
  /** 按数值从低到高排列的等宽色阶。 */
  readonly palette?: readonly string[];
  /** 相邻单元格之间的间隙，默认 1 个逻辑像素。 */
  readonly gap?: number;
}

/** x、y 两个带状标度决定格子，value 标度把数值映射到 [0, 1]。 */
export function createHeatmapMark<T = Record<string, unknown>>(options: HeatmapMarkOptions = {}): MarkDefinition<T> {
  const palette = options.palette?.length ? options.palette : [...defaultSeries('light')].reverse();
  const gap = Math.max(0, options.gap ?? 1);

  return {
    type: 'heatmap',
    create() {
      return Node.create('rect', { stroke: 'none' });
    },
    update(node, row, ctx) {
      const x = project(ctx.scales.x, row.values.x);
      const y = project(ctx.scales.y, row.values.y);
      const value = project(ctx.scales.value, row.values.value);
      const dx = (ctx.scales.x?.bandwidth?.() ?? 0) / 2;
      const dy = (ctx.scales.y?.bandwidth?.() ?? 0) / 2;
      if (x === undefined || y === undefined || value === undefined || dx <= 0 || dy <= 0) {
        node.setVisible(false);
        return;
      }

      const a = toScreen(ctx, x - dx, y - dy);
      const b = toScreen(ctx, x + dx, y + dy);
      if (!a || !b || a[0] === b[0] || a[1] === b[1]) {
        node.setVisible(false);
        return;
      }

      if (!node.visible) node.setVisible(true);
      const index = Math.max(0, Math.min(palette.length - 1, Math.floor(value * palette.length)));
      const fill = palette[index];
      if (node.attrs.get('fill') !== fill) node.attrs.set('fill', fill);

      // 每个方向独立缩小间隙，至少保留 1 像素，带宽不足 1 像素时铺满。
      const width = Math.abs(b[0] - a[0]);
      const height = Math.abs(b[1] - a[1]);
      const gapX = Math.min(gap, Math.max(0, width - 1));
      const gapY = Math.min(gap, Math.max(0, height - 1));
      (node.shape as RectShape).from(Math.min(a[0], b[0]) + gapX / 2, Math.min(a[1], b[1]) + gapY / 2, width - gapX, height - gapY);
    },
  };
}

export const heatmapMark: MarkDefinition = /* @__PURE__ */ createHeatmapMark();
