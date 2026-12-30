import { Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR } from '../palette/series';
import { SNAP_SCALE } from '../transition/layout';

import { baselineOf, project, toScreen } from './base';

import type { MarkDefinition, Scale } from '../types';
import type { RectShape } from '@weiliang0121/rendx-engine';

export interface BarMarkOptions {
  /**
   * 柱宽相对带宽的比例，默认 1。分组时按单个组内槽位的带宽计算。
   *
   * 间隙要在**标度**上留（`bandScale({paddingInner})`），不要在 mark 上缩：
   * 标度负责“一根柱子占多宽”，mark 只决定“在那一格里画多满”。两处都缩会让间隙翻倍。
   */
  readonly width?: number;
  /** 按 color 类别并排绘制。直接使用工厂时需提供值域为 [0, 1] 的 color 带状标度。 */
  readonly grouped?: boolean;
  /** 数值轴，默认 `'y'`（竖向柱）。横向条形图用 `'x'`。 */
  readonly valueAxis?: 'x' | 'y';
  /** 基线通道名，默认数值轴自己；行上带 `<通道>0` 时优先用行上的值（堆叠图） */
  readonly baselineChannel?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

/** 绘制与交互共用槽位判断，色域以外的类别没有槽位。 */
export function groupOffset(color: Scale | undefined, value: unknown, slot = color?.bandwidth?.() ?? 0) {
  if (!color || !(slot > 0 && slot <= 1) || color.range[0] !== 0 || color.range[1] !== 1) return undefined;
  const offset = project(color, value);
  return offset !== undefined && offset >= 0 && offset <= 1 ? offset : undefined;
}

/**
 * 柱形 mark。
 *
 * 几何只有三件事：类别轴上取中心、数值轴上取两端（值、基线）、宽度取带宽。
 * 基线不是写死的 0——堆叠图里中段柱子的底是前一段的顶，所以它来自
 * `baselineOf`（行上的 `<通道>0` → 通道配置的 `baseline` → 0）。
 */
export function createBarMark<T = Record<string, unknown>>(options: BarMarkOptions = {}): MarkDefinition<T> {
  const { width: widthFactor = 1, grouped = false, valueAxis = 'y', baselineChannel, fill = DEFAULT_MARK_COLOR, stroke = 'none', strokeWidth } = options;
  const categoryAxis = valueAxis === 'y' ? 'x' : 'y';

  return {
    type: 'bar',
    // 新行直接使用目标槽位，复用的行也要同时切换，避免不同组在过渡中重叠。
    ...(grouped && { [SNAP_SCALE]: 'color' }),
    create() {
      return Node.create('rect', { fill, stroke, strokeWidth });
    },
    update(node, row, ctx) {
      const catScale = ctx.scales[categoryAxis];
      const valueScale = ctx.scales[valueAxis];
      const band = catScale?.bandwidth?.() ?? 0;
      let thickness = band * widthFactor;

      let center = project(catScale, row.values[categoryAxis]);
      const value = project(valueScale, row.values[valueAxis]);
      const base = project(valueScale, baselineOf(ctx, baselineChannel ?? valueAxis, row.values));

      if (center === undefined || value === undefined || base === undefined) {
        // 缺值不画：留在零上会冒充真实数据，而节点的身份还要保留（下次数据回来仍是同一个）
        node.setVisible(false);
        return;
      }

      if (grouped) {
        // 组内位置由共享色域决定，某个主类别缺少一行时仍为它留空。
        const color = ctx.scales.color;
        const slot = color?.bandwidth?.() ?? 0;
        const offset = groupOffset(color, row.values.color, slot);
        if (band <= 0 || offset === undefined) {
          node.setVisible(false);
          return;
        }
        center += (offset - 0.5) * band;
        thickness *= slot;
      }

      const near = valueAxis === 'y' ? [center - thickness / 2, Math.min(value, base)] : [Math.min(value, base), center - thickness / 2];
      const far = valueAxis === 'y' ? [center + thickness / 2, Math.max(value, base)] : [Math.max(value, base), center + thickness / 2];

      const a = toScreen(ctx, near[0], near[1]);
      const b = toScreen(ctx, far[0], far[1]);
      if (!a || !b) {
        node.setVisible(false);
        return;
      }

      if (!node.visible) node.setVisible(true);
      // 几何交给 `from()`：形状自己标脏（`needUpdate`），重绘与包围盒都由它带起来
      (node.shape as RectShape).from(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    },
  };
}

/** 默认柱形 mark：竖向、满带宽、基线取通道配置 */
export const barMark: MarkDefinition = /* @__PURE__ */ createBarMark();
