import { Node } from '@weiliang0121/rendx-engine';

import { toNumber } from '../channel/channel';
import { DEFAULT_OUTLINE_COLOR } from '../palette/series';

import { project } from './base';

import type { MarkContext, MarkDefinition, MarkRow, Scale } from '../types';
import type { PathShape } from '@weiliang0121/rendx-engine';

/** 一根误差棒在通道表里的名字 */
export interface ErrorChannelNames {
  readonly lo: string;
  readonly hi: string;
  /** 中心值：几何不用它（线就画在类别中心），但命中与 tooltip 从它取值 */
  readonly center: string;
}

export const DEFAULT_ERROR_CHANNELS: ErrorChannelNames = { lo: 'lo', hi: 'hi', center: 'center' };

export interface ErrorMarkOptions {
  /** 值轴，默认 `'y'`（竖棒）。横向误差棒用 `'x'` */
  readonly valueAxis?: 'x' | 'y';
  /** 端帽宽相对带宽的比例，默认 0.4。和柱宽、箱宽同一条口径：间隙归标度，mark 只决定画多满 */
  readonly width?: number;
  readonly strokeWidth?: number;
  readonly stroke?: string;
  readonly channels?: Partial<ErrorChannelNames>;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * 误差棒 mark。
 *
 * **一个数据行一个节点，一条 `path` 画完「竖线 + 两个端帽」**：
 * 三条线段都是 `stroke`，所以整个 mark 只有一种描边色——误差棒本来就是一维区间，
 * 中段与两端没有需要区分的语义（这一条与箱线图的取舍相同）。
 *
 * 中心值不画：要做「点 + 误差棒」就叠一个子层（`{type: 'point', channels: {y: {field: 'center'}}}`），
 * 而不是让这个 mark 再多吃一个 `fill`——一条 path 只有一个 fill，画点会把三条线段一起填成多边形。
 *
 * 区间零宽（`lo === hi`，例如只有一个观测）时画成一个十字：不是“没有误差”，
 * 是“按这个口径算出来的误差是 0”，隐掉会让人以为这组数据缺失。
 */
export function createErrorMark<T = Record<string, unknown>>(options: ErrorMarkOptions = {}): MarkDefinition<T> {
  const { valueAxis = 'y', width = 0.4, strokeWidth = 1, stroke = DEFAULT_OUTLINE_COLOR } = options;
  const names: ErrorChannelNames = { ...DEFAULT_ERROR_CHANNELS, ...options.channels };
  const categoryAxis = valueAxis === 'y' ? 'x' : 'y';

  return {
    type: 'errorbar',
    create() {
      return Node.create('path', { fill: 'none', stroke, strokeWidth });
    },
    update(node: Node, row: MarkRow<T>, ctx: MarkContext) {
      const categoryScale = ctx.scales[categoryAxis];
      // 值轴标度：正常是 `scales.<valueAxis>`；只给统计量通道配了标度时退回到它们
      // （lo / hi 必须共用同一个实例，否则区间两端各按各的域量）
      const valueScale: Scale | undefined = ctx.scales[valueAxis] ?? ctx.scales[names.lo] ?? ctx.scales[names.hi];

      const band = categoryScale?.bandwidth?.() ?? 0;
      const capHalf = Math.max(0.5, (band * width) / 2);
      const centerAt = project(categoryScale, row.values[categoryAxis]);

      const loValue = toNumber(row.values[names.lo]);
      const hiValue = toNumber(row.values[names.hi]);
      const loPx = project(valueScale, loValue);
      const hiPx = project(valueScale, hiValue);

      if (centerAt === undefined || loPx === undefined || hiPx === undefined) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);

      const px = (cat: number, val: number) => {
        const [x, y] = ctx.coord.map(valueAxis === 'y' ? cat : val, valueAxis === 'y' ? val : cat);
        return [round(x), round(y)] as const;
      };

      // 两端不假设方向：range 反写（值大的在上）时 loPx > hiPx，取 min/max 即可
      const start = Math.min(loPx, hiPx);
      const end = Math.max(loPx, hiPx);
      const segments: string[] = [];

      const barStart = px(centerAt, start);
      const barEnd = px(centerAt, end);
      segments.push(`M${barStart[0]},${barStart[1]}L${barEnd[0]},${barEnd[1]}`);

      const capStart0 = px(centerAt - capHalf, start);
      const capStart1 = px(centerAt + capHalf, start);
      segments.push(`M${capStart0[0]},${capStart0[1]}L${capStart1[0]},${capStart1[1]}`);

      const capEnd0 = px(centerAt - capHalf, end);
      const capEnd1 = px(centerAt + capHalf, end);
      segments.push(`M${capEnd0[0]},${capEnd0[1]}L${capEnd1[0]},${capEnd1[1]}`);

      (node.shape as PathShape).from(segments.join(''));
    },
  };
}

/** 默认误差棒 mark */
export const errorMark: MarkDefinition = /* @__PURE__ */ createErrorMark();
