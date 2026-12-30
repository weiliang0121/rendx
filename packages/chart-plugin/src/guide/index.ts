import { buildAxis } from './axis';
import { buildCustom } from './custom';
import { buildGrid } from './grid';
import { buildLegend } from './legend';

import type { AxisGuideOptions } from './axis';
import type { CustomGuideOptions } from './custom';
import type { GridGuideOptions } from './grid';
import type { LegendGuideOptions } from './legend';
import type { GuideContext, GuideNodeSpec } from './types';

export { buildAxis, axisSize } from './axis';
export { buildCustom } from './custom';
export { buildGrid } from './grid';
export { buildLegend } from './legend';
export { guideScales } from './scales';
export { defaultMaxLabels, guideTicks, inferTickCount } from './ticks';

export type { AxisGuideOptions, AxisLabelOptions, AxisLineOptions, AxisSide, AxisTickLineOptions, AxisTitleOptions } from './axis';
export type { CustomGuideOptions } from './custom';
export type { GridGuideOptions } from './grid';
export type { LegendGuideOptions, LegendItem } from './legend';
export type { GuideContext, GuideGeometry, GuideLayerName, GuideNodeSpec, GuideRectGeometry, GuideLineGeometry, GuidePathGeometry, GuideTextGeometry, GuideTick, NumberTickFormat, TickFormat, TickOptions } from './types';

/**
 * 一张图上可以挂的 guide。
 *
 * 三个内置成员靠 `type` 区分，第四种是 `'custom'`：内置三种覆盖不到的形状（阈值线、区间带、
 * 注记）由调用方给一个求值函数，见 `CustomGuideOptions`。
 *
 * 四种走同一条路：`buildGuides` 求值成 `GuideNodeSpec[]` 之后，建节点、按 id 复用、
 * 分三层、淡入淡出全都一样——自定义 guide 不是一条旁路。
 */
export type GuideSpec = AxisGuideOptions | GridGuideOptions | LegendGuideOptions | CustomGuideOptions;

/**
 * 不给 `id` 时的默认名字。
 *
 * 只给定 `axis` 时是 `axis-x` / `axis-y`；写了 `side` 就把那一侧带上——双轴图的两条 y 轴
 * 本来就应该得到两个不同的名字，而不是靠重名加序号去区分左与右。
 */
function defaultGuideId(spec: GuideSpec): string {
  if (spec.type !== 'axis') return spec.type;
  const axis = spec.axis ?? 'x';
  return spec.side ? `axis-${axis}-${spec.side}` : `axis-${axis}`;
}

/** 整张图统一编号，再按面板筛选。预留声明中的名字，避免自动后缀占用已有 id。 */
export function identifyGuides(specs: readonly GuideSpec[]) {
  if (!specs.length) return [];
  const names = specs.map((spec) => spec.id ?? defaultGuideId(spec));
  const reserved = new Set(names);
  const counts = new Map<string, number>();
  return specs.map((spec, index) => {
    const base = names[index];
    let count = (counts.get(base) ?? 0) + 1;
    while (count > 1 && reserved.has(`${base}#${count}`)) count++;
    counts.set(base, count);
    return { spec, prefix: count === 1 ? base : `${base}#${count}` };
  });
}

export function buildGuide(spec: GuideSpec, ctx: GuideContext, prefix: string): GuideNodeSpec[] {
  if (spec.type === 'axis') return buildAxis(spec, ctx, prefix);
  if (spec.type === 'grid') return buildGrid(spec, ctx, prefix);
  if (spec.type === 'custom') return buildCustom(spec, ctx, prefix);
  return buildLegend(spec, ctx, prefix);
}

/**
 * 把 guide 声明求值成节点清单。
 *
 * 纯函数：同一份 `(specs, context)` 永远给出同样的坐标，所以轴的每个刻度位置都能
 * 在单测里逐值断言——不需要浏览器、不需要字体、也不会有“这次跑出来不一样”。
 *
 * `id` 只在一张图内唯一：不给 `id` 时按类型（轴带上方向）自动起名，重名加序号。
 * 节点复用靠这个 id，不靠数组下标——所以中途插入一条 guide 不会让后面全部重建。
 *
 * 想读别的子层的标度就给 guide 写 `child`：`ctx.scalesFor` 由插件提供，缺省时只有图级那一份，
 * 所以这个函数对「同一份 specs + context」仍然是纯的，双轴图的左右两条轴也能逐值断言。
 */
export function buildGuides(specs: readonly GuideSpec[], ctx: GuideContext): GuideNodeSpec[] {
  return identifyGuides(specs).flatMap(({ spec, prefix }) => buildGuide(spec, ctx, prefix));
}
