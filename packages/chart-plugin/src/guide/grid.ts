import { guideScales } from './scales';
import { guideTicks } from './ticks';

import type { GuideContext, GuideNodeSpec, TickOptions } from './types';

/**
 * 网格线。
 *
 * 落在 `grid` 层——**在 marks 之下**：横线压在柱子上会把柱子切出条纹，
 * 所以它不能和轴线、图例共用 `guides` 层。这一点只能靠分层解决，靠 z 序调参数不行。
 */
export interface GridGuideOptions {
  readonly type: 'grid';
  readonly id?: string;
  /** `'y'` 画横向网格（对应 y 标度），`'x'` 画纵向；默认 `'y'` */
  readonly axis?: 'x' | 'y';
  /** 读哪个 mark 子层的标度，缺省图级；双轴图里右轴的网格要指向右轴那个子层 */
  readonly child?: string;
  readonly tick?: TickOptions;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  /** 虚线样式，例如 `[4, 4]`；空数组表示实线 */
  readonly dash?: readonly number[];
  readonly hidden?: boolean;
}

const DEFAULT_STROKE = '#eef1f5';

export function buildGrid(options: GridGuideOptions, ctx: GuideContext, prefix: string): GuideNodeSpec[] {
  if (options.hidden) return [];
  const { coord, plot } = ctx;
  const axis = options.axis ?? 'y';
  const scale = guideScales(ctx, options.child)[axis];
  if (!scale) return [];

  const extent = axis === 'x' ? plot.width : plot.height;
  const ticks = guideTicks(scale, extent, options.tick ?? {}, ctx.dpr ?? 1);
  const attrs: Record<string, unknown> = { stroke: options.stroke ?? DEFAULT_STROKE, strokeWidth: options.strokeWidth ?? 1 };
  const dash = options.dash ?? [];
  if (dash.length > 0) attrs.strokeDasharray = dash.join(',');

  const [x0, y0] = coord.map(0, 0);
  const [x1, y1] = coord.map(plot.width, plot.height);

  return ticks.map((tick) => {
    if (axis === 'y') {
      const [, ty] = coord.map(0, tick.position);
      return { id: `${prefix}:line:${tick.index}`, layer: 'grid', attrs, geometry: { kind: 'line', x1: x0, y1: ty, x2: x1, y2: ty } };
    }
    const [tx] = coord.map(tick.position, 0);
    return { id: `${prefix}:line:${tick.index}`, layer: 'grid', attrs, geometry: { kind: 'line', x1: tx, y1: y0, x2: tx, y2: y1 } };
  });
}
