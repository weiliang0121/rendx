import type { Scale } from '../types';
import type { GuideContext } from './types';

/** 空表：子层不存在时用它，让每条 guide 都自然地产出 0 个节点 */
const NO_SCALES: Readonly<Record<string, Scale>> = {};

/**
 * 一条 guide 该读哪一套标度。
 *
 * 不给 `child` 就是图级那份（第一个子层的视角）；给了就取那个子层的标度。
 * 双轴图里「柱看左轴、线看右轴」就是靠这个：两个子层的 `y` 是两个不同的实例，
 * 域也不同，所以同一个数值在左右两边的 y 位置也不一样。
 *
 * 子层不存在时返回空表，那条轴**一个节点都不产出**。这里刻意不做回退：
 * 悄悄改用另一条轴的数值，会画出一条看起来正常、实际量纲是错的轴。
 */
export function guideScales(ctx: GuideContext, child?: string): Readonly<Record<string, Scale>> {
  if (!child) return ctx.scales;
  return ctx.scalesFor?.(child) ?? NO_SCALES;
}
