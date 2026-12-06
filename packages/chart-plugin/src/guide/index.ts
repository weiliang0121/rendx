import {buildAxis} from './axis';
import {buildGrid} from './grid';
import {buildLegend} from './legend';

import type {AxisGuideOptions} from './axis';
import type {GridGuideOptions} from './grid';
import type {LegendGuideOptions} from './legend';
import type {GuideContext, GuideNodeSpec} from './types';

export {buildAxis, axisSize} from './axis';
export {buildGrid} from './grid';
export {buildLegend} from './legend';
export {defaultMaxLabels, guideTicks, inferTickCount} from './ticks';

export type {AxisGuideOptions, AxisLabelOptions, AxisLineOptions, AxisTickLineOptions, AxisTitleOptions} from './axis';
export type {GridGuideOptions} from './grid';
export type {LegendGuideOptions, LegendItem} from './legend';
export type {GuideContext, GuideGeometry, GuideLayerName, GuideNodeSpec, GuideRectGeometry, GuideLineGeometry, GuidePathGeometry, GuideTextGeometry, GuideTick, TickOptions} from './types';

/** 一张图上可以挂的 guide。三个成员靠 `type` 区分，没有第四个概念 */
export type GuideSpec = AxisGuideOptions | GridGuideOptions | LegendGuideOptions;

/**
 * 把 guide 声明求值成节点清单。
 *
 * 纯函数：同一份 `(specs, context)` 永远给出同样的坐标，所以轴的每个刻度位置都能
 * 在单测里逐值断言——不需要浏览器、不需要字体、也不会有“这次跑出来不一样”。
 *
 * `id` 只在一张图内唯一：不给 `id` 时按类型（轴带上方向）自动起名，重名加序号。
 * 节点复用靠这个 id，不靠数组下标——所以中途插入一条 guide 不会让后面全部重建。
 */
export function buildGuides(specs: readonly GuideSpec[], ctx: GuideContext): GuideNodeSpec[] {
  const out: GuideNodeSpec[] = [];
  const used = new Map<string, number>();

  for (const spec of specs) {
    const base = spec.id ?? (spec.type === 'axis' ? `axis-${spec.axis ?? 'x'}` : spec.type);
    const seen = (used.get(base) ?? 0) + 1;
    used.set(base, seen);
    const prefix = seen === 1 ? base : `${base}#${seen}`;

    if (spec.type === 'axis') out.push(...buildAxis(spec, ctx, prefix));
    else if (spec.type === 'grid') out.push(...buildGrid(spec, ctx, prefix));
    else out.push(...buildLegend(spec, ctx, prefix));
  }

  return out;
}
