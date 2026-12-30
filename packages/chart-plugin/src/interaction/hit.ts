import { toKey } from '../channel';
import { project } from '../mark';

import type { Coord, Key, PlotRect, Scale } from '../types';

/**
 * 逻辑命中：从像素反推数据，**不看节点**。
 *
 * 和「节点命中」是两件事。节点命中问的是「指针压在哪块墨上」，所以折线那种细路径几乎点不中、
 * 面积铺满 plot 的包围盒又会把空白处算成它；逻辑命中问的是「指针这一列是哪一行」，
 * 用的是标度的 `invert`（一次除法），因此细线、被盖住的行、压到亚像素的类别一样点得中。
 *
 * 代价要认：它不区分「指在图形上」和「指在图形旁边」。连续轴靠 `radius` 画一条像素上限，
 * 类别轴靠带宽——整列都算命中，这正是柱状图想要的手感。
 */
export type HitAxis = 'x' | 'y';

/** 参与命中的一行：key、原始下标、以及**驱动子层**解析出来的通道值 */
export interface HitRow {
  readonly key: Key;
  readonly index: number;
  readonly values: Readonly<Record<string, unknown>>;
}

/** 一次命中查询的输入。`coord` / `scales` / `rows` 都取自同一个面板、同一个子层。 */
export interface HitQuery {
  /** 同时匹配两个类别轴，供热力图按单元格命中。 */
  readonly cell?: boolean;
  readonly coord: Coord;
  readonly scales: Readonly<Record<string, Scale>>;
  readonly rows: readonly HitRow[];
  /** 按哪个通道就近，默认 `'x'`（横向条形图用 `'y'`） */
  readonly axis?: HitAxis;
  /**
   * 连续轴上允许的最大像素距离，常量、不测量。
   * 不写就是不设上限：整条 plot 都有命中（折线常用），散点要精确就得给。
   */
  readonly radius?: number;
}

export interface LogicalHit {
  /** 命中的行：类别轴上同一列可能有多个 key（分组柱），连续轴上恒为 1 个 */
  readonly rows: readonly HitRow[];
  /** 指针反解出的数据坐标。像素是真值，所以它未必等于命中行的值 */
  readonly x: unknown;
  readonly y: unknown;
}

/**
 * 命中查询的条件。
 *
 * 这里没有「容差」这种模糊参数：类别轴上的容差就是带宽（整列都算），
 * 连续轴上的上限是 `radius`——一个给定的像素常量，不是拿图形尺寸算出来的。
 */
export interface HitOptions {
  /** 按哪个通道就近，默认 `'x'`（横向条形图用 `'y'`） */
  readonly axis?: HitAxis;
  /** 连续轴上允许的最大像素距离；不写就是不设上限 */
  readonly radius?: number;
  /** 用哪个子层的数据做就近判断；缺省取第一个带这个通道标度的子层 */
  readonly by?: string;
  /** 限定面板（facet）；不写就按指针落在哪一格自动判定 */
  readonly panel?: string;
}

/** 点在 plot 内（边界算内）。tooltip 只在 plot 里有意义：轴带与标题带上不该弹 */
export function containsPoint(plot: PlotRect, px: number, py: number): boolean {
  return px >= plot.x && px <= plot.x + plot.width && py >= plot.y && py <= plot.y + plot.height;
}

/**
 * 一行在 plot 本地像素里的位置。
 *
 * 与 mark 走同一个 `project`：类别值先 `toKey` 再查表，连续值先 `toNumber`，缺值返回 `undefined`。
 * 命中与绘制用同一套取键口径，是「看到的和点到的」为同一行前提。
 */
export function rowPixel(query: HitQuery, row: HitRow): [number | undefined, number | undefined] {
  if (query.cell && project(query.scales.value, row.values.value) === undefined) return [undefined, undefined];
  return [project(query.scales.x, row.values.x), project(query.scales.y, row.values.y)];
}

/** 像素 → 命中的行。返回 `null` 表示这一列没有数据（空域、缺值、超出 `radius`）。 */
export function logicalHit(query: HitQuery, px: number, py: number): LogicalHit | null {
  const axis = query.axis ?? 'x';
  const driver = query.scales[axis];
  if (!driver) return null;

  const [lx, ly] = query.coord.invert(px, py);
  const local = axis === 'x' ? lx : ly;
  const xScale = query.scales.x;
  const yScale = query.scales.y;

  // 极坐标：非驱动轴的那个数是**半径**，要先过一遍该轴标度的 range。
  // 饼图的环孔、圆形以外的矩形四角在图上没有墨，落在那里不该命中任何扇形；
  // 直角坐标系没有这一层：它的 plot 矩形就是 range，包含判定已经在外面做过了。
  if (query.coord.kind === 'polar') {
    const other = query.scales[axis === 'x' ? 'y' : 'x'];
    if (other) {
      const lo = Math.min(other.range[0], other.range[1]);
      const hi = Math.max(other.range[0], other.range[1]);
      const radius = axis === 'x' ? ly : lx;
      if (radius < lo || radius > hi) return null;
    }
  }

  const x = xScale ? xScale.invert(lx) : undefined;
  const y = yScale ? yScale.invert(ly) : undefined;

  if (query.cell) {
    if (x === undefined || y === undefined || !xScale?.bandwidth?.() || !yScale?.bandwidth?.()) return null;
    const rows = query.rows.filter(({ values }) => values.x != null && values.y != null && toKey(values.x) === x && toKey(values.y) === y && project(query.scales.value, values.value) !== undefined);
    return rows.length ? { rows, x, y } : null;
  }

  // 类别轴（band / point）：`invert` 已按「离哪个类别中心最近」归属，整列都算命中。
  // 这里不比较像素距离：step 小于一个设备像素时几何已经不可分，但 invert 仍然精确，
  // 而命中要的正是「这一列是谁」。
  if (typeof driver.step === 'function') {
    const category = toKey(driver.invert(local));
    const rows = query.rows.filter((row) => toKey(row.values[axis]) === category);
    return rows.length === 0 ? null : { rows, x, y };
  }

  // 区段语义：行上带 `<通道>0`（饼图扇区、堆叠段）时，这一轴的值是一个**区间**。
  // 这时“就近找点”是错的：一个跨 120° 的扇区，中间离两端都远，最近的那一行会是
  // 隔壁扇区的端点。先按区间包含判定，落在缝隙里就是不命中。
  // 触发条件是**第一行带这个基址**，而不是“整张图开了堆叠”——堆叠本来就是行长属性的。
  if (query.rows.length > 0 && query.rows[0].values[`${axis}0`] !== undefined) {
    for (const row of query.rows) {
      const from = project(driver, row.values[`${axis}0`]);
      const to = project(driver, row.values[axis]);
      if (from === undefined || to === undefined) continue;
      if (local >= Math.min(from, to) && local <= Math.max(from, to)) return { rows: [row], x, y };
    }
    return null;
  }

  // 候选行在驱动轴上未必有序，逐行比较投影距离。
  let best: HitRow | null = null;
  let bestDistance = Infinity;
  for (const row of query.rows) {
    const at = project(driver, row.values[axis]);
    if (at === undefined) continue;
    const distance = Math.abs(at - local);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = row;
    }
  }
  if (!best) return null;
  if (query.radius !== undefined && bestDistance > query.radius) return null;
  return { rows: [best], x, y };
}
